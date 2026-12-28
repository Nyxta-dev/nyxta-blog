import { error, redirect } from '@sveltejs/kit';
import {
	getPostByOldSlug,
	getPostBySlug,
	getVisibleContentTypes,
	isSectionVisible,
	listAllPosts,
	listDrawingUploadSummaries,
	listFolders,
	listMitreTechniques,
	listPublishedPosts,
	listTags,
	listTopics,
	type Post
} from './db';
import { localSvgCoverId } from './security';
import { authorProfileUrl } from './legal';
import { estimateReadingMinutes, renderMarkdownWithHeadings, sanitizeRenderedHtml } from './markdown';
import {
	autoLinkGlossaryHtml,
	findBacklinks,
	resolveGuideSteps,
	resolveRelatedPosts
} from './linking';
import { formatPostAsMarkdown, getPublicSiteUrl, markdownResponse } from './agentMarkdown';
import { buildFolderBreadcrumb, buildFolderPathSegments } from '#lib/folders';
import { groupGlossary } from '#lib/glossaryIndex';
import {
	SECTION_CONFIGS,
	applyDraftRevisionToPost,
	contentUrlForItem,
	getLicenseInfo,
	glossaryEnglishName,
	hasUpdateDraft,
	isComplianceTopic,
	isReviewOverdue,
	markdownUrlForItem,
	type ContentType
} from '#lib/contentModel';

export interface FolderFilterOption {
	value: string;
	label: string;
	count: number;
}

export async function loadSectionOverview(
	type: ContentType,
	url: URL,
	options: {
		includeHidden?: boolean;
		setHeaders?: (headers: Record<string, string>) => void;
	} = {}
) {
	const visible = await isSectionVisible(type);
	if (!visible && !options.includeHidden) {
		error(404, 'Bereich nicht gefunden');
	}
	if (!visible) {
		options.setHeaders?.({ 'Cache-Control': 'private, no-store' });
	}

	const activeTopic = url.searchParams.get('topic')?.trim() || '';
	const activeFolder = url.searchParams.get('folder')?.trim() || '';
	const activeTag = url.searchParams.get('tag')?.trim() || '';
	const activeMitre = url.searchParams.get('mitre')?.trim().toUpperCase() || '';
	const activeQuery = url.searchParams.get('q')?.trim() || '';

	const [items, allOfType, topics, tags, mitreTechniques, folders] = await Promise.all([
		listPublishedPosts({
			type,
			topic: activeTopic || undefined,
			folder: activeFolder || undefined,
			tag: activeTag || undefined,
			mitre: activeMitre || undefined,
			q: activeQuery || undefined
		}),
		listPublishedPosts({ type }),
		listTopics(type),
		listTags(type),
		listMitreTechniques(type),
		listFolders()
	]);

	// Build folder options actually present among published items of this type
	const folderMap = new Map<string, FolderFilterOption>();
	for (const p of allOfType) {
		if (p.folder_id === null) continue;
		const segs = buildFolderPathSegments(p.folder_id, folders);
		const value = segs.join('/');
		const label = buildFolderBreadcrumb(p.folder_id, folders);
		if (!value || !label) continue;
		const existing = folderMap.get(value);
		if (existing) existing.count++;
		else folderMap.set(value, { value, label, count: 1 });
	}
	const folderOptions = [...folderMap.values()].sort((a, b) =>
		a.label.localeCompare(b.label, 'de', { sensitivity: 'base' })
	);

	const enriched = items.map((p) => ({
		...p,
		url: contentUrlForItem(p),
		folderLabel: buildFolderBreadcrumb(p.folder_id, folders),
		readingMinutes: estimateReadingMinutes(p.body_md),
		licenseInfo: getLicenseInfo(p.license, p.type)
	}));

	return {
		section: SECTION_CONFIGS[type],
		sectionHidden: !visible,
		items: enriched,
		totalInSection: allOfType.length,
		activeTopic,
		activeFolder,
		activeTag,
		activeMitre,
		activeQuery,
		topics,
		tags,
		mitreTechniques,
		folderOptions
	};
}

export async function loadGlossaryOverview(
	url: URL,
	options?: Parameters<typeof loadSectionOverview>[2]
) {
	const { section, sectionHidden, items, totalInSection, topics, ...active } =
		await loadSectionOverview('glossar', url, options);
	return {
		section,
		sectionHidden,
		totalInSection,
		topics,
		activeTopic: active.activeTopic,
		activeQuery: active.activeQuery,
		// Old links may still filter by folder, tag, or MITRE technique.
		hasActiveFilter: Boolean(
			active.activeTopic ||
				active.activeQuery ||
				active.activeFolder ||
				active.activeTag ||
				active.activeMitre
		),
		count: items.length,
		groups: groupGlossary(
			items.map((item) => ({
				slug: item.slug,
				title: item.title,
				url: item.url,
				englishName: glossaryEnglishName(item),
				short: item.meta?.short || item.excerpt
			}))
		)
	};
}

export const findPost = async (slug: string, includeDrafts: boolean) =>
	(await getPostBySlug(slug, includeDrafts)) ?? (await getPostByOldSlug(slug, includeDrafts));

export async function loadContentDetail(options: {
	slug: string;
	expectedType: ContentType;
	includeDrafts: boolean;
	url: URL;
	setHeaders?: (headers: Record<string, string>) => void;
}) {
	const [rawPost, visibleTypes] = await Promise.all([
		findPost(options.slug, options.includeDrafts),
		getVisibleContentTypes()
	]);
	if (!rawPost) {
		error(404, 'Inhalt nicht gefunden');
	}

	const wantsDraftPreview =
		options.includeDrafts &&
		options.url.searchParams.get('preview') === 'draft' &&
		hasUpdateDraft(rawPost);
	const post = wantsDraftPreview ? applyDraftRevisionToPost(rawPost) : rawPost;

	const visibleSet = new Set<ContentType>(visibleTypes);
	const sectionVisible = visibleSet.has(post.type);
	if (!sectionVisible && !options.includeDrafts) {
		error(404, 'Inhalt nicht gefunden');
	}

	if (post.status !== 'published' || wantsDraftPreview || !sectionVisible) {
		options.setHeaders?.({ 'Cache-Control': 'private, no-store' });
	}

	// Preserve old addresses and /posts/<slug> links of non-beitrag items.
	if (post.type !== options.expectedType || rawPost.slug !== options.slug) {
		const target = contentUrlForItem({ type: post.type, slug: rawPost.slug });
		const permanent = post.status === 'published' && sectionVisible && !wantsDraftPreview;
		// Browsers keep a 301 forever by default, which would loop once a post gets its old slug back.
		if (permanent) options.setHeaders?.({ 'Cache-Control': 'public, max-age=120' });
		redirect(
			permanent ? 301 : 302,
			`${target}${options.url.search}`
		);
	}

	const [rawAllPublished, drawingUploads, folders, allPostsForPreview] = await Promise.all([
		listPublishedPosts(),
		listDrawingUploadSummaries(),
		listFolders(),
		options.includeDrafts ? listAllPosts() : Promise.resolve(null)
	]);
	const allPublished = options.includeDrafts
		? rawAllPublished
		: rawAllPublished.filter((p) => visibleSet.has(p.type));
	const embedTargets = allPostsForPreview ?? allPublished;
	const drawingUploadUrls = new Set(drawingUploads.map((u) => u.url));
	const glossaryEntries = allPublished.filter((p) => p.type === 'glossar');

	const sameTypePublished = allPublished.filter((p) => p.type === post.type);
	const idx = sameTypePublished.findIndex((p) => p.slug === post.slug);
	const newerPost = idx > 0 ? sameTypePublished[idx - 1] : null;
	const olderPost = idx >= 0 && idx < sameTypePublished.length - 1 ? sameTypePublished[idx + 1] : null;

	const rendered = renderMarkdownWithHeadings(post.body_md, {
		drawingUploadUrls,
		embedTargets,
		allowDraftEmbeds: options.includeDrafts,
		currentSlug: post.slug
	});
	const bodyHtml = sanitizeRenderedHtml(autoLinkGlossaryHtml(rendered.html, glossaryEntries, post.slug));

	const relatedPosts = resolveRelatedPosts(post, allPublished);
	const backlinks = findBacklinks(rawPost, allPublished);
	const licenseInfo = getLicenseInfo(post.license, post.type);
	const complianceNotice = isComplianceTopic(post.topic);
	const reviewOverdue = isReviewOverdue(post.reviewed_at, post.review_interval);

	// Guided view for `leitfaden` (Issue #6)
	let guideSteps: Array<{
		stepNumber: number;
		slug: string;
		title: string;
		excerpt: string;
		url: string;
		stepUrl: string;
		estimated_time?: string;
		readingMinutes: number;
	}> = [];
	let activeStep: {
		stepNumber: number;
		totalSteps: number;
		post: Post;
		bodyHtml: string;
		readingMinutes: number;
		prevUrl: string | null;
		nextUrl: string | null;
		prevTitle: string | null;
		nextTitle: string | null;
		overviewUrl: string;
	} | null = null;

	if (post.type === 'leitfaden') {
		const resolved = resolveGuideSteps(post, allPublished);
		const overviewUrl = contentUrlForItem(post);
		guideSteps = resolved.map((stepPost, i) => ({
			stepNumber: i + 1,
			slug: stepPost.slug,
			title: stepPost.title,
			excerpt: stepPost.excerpt || stepPost.meta?.short || '',
			url: contentUrlForItem(stepPost),
			stepUrl: `${overviewUrl}?schritt=${i + 1}`,
			estimated_time: stepPost.meta?.estimated_time,
			readingMinutes: estimateReadingMinutes(stepPost.body_md)
		}));

		const rawStep = options.url.searchParams.get('schritt');
		if (rawStep !== null) {
			const requestedNum = Number.parseInt(rawStep, 10);
			if (Number.isFinite(requestedNum) && requestedNum >= 1 && requestedNum <= resolved.length) {
				const stepPost = resolved[requestedNum - 1];
				const stepRendered = renderMarkdownWithHeadings(stepPost.body_md, {
					drawingUploadUrls,
					embedTargets,
					allowDraftEmbeds: options.includeDrafts,
					currentSlug: stepPost.slug
				});
				const stepBodyHtml = sanitizeRenderedHtml(
					autoLinkGlossaryHtml(stepRendered.html, glossaryEntries, stepPost.slug)
				);
				const prevStep = requestedNum > 1 ? resolved[requestedNum - 2] : null;
				const nextStep = requestedNum < resolved.length ? resolved[requestedNum] : null;
				activeStep = {
					stepNumber: requestedNum,
					totalSteps: resolved.length,
					post: stepPost,
					bodyHtml: stepBodyHtml,
					readingMinutes: estimateReadingMinutes(stepPost.body_md),
					prevUrl: prevStep ? `${overviewUrl}?schritt=${requestedNum - 1}` : null,
					nextUrl: nextStep ? `${overviewUrl}?schritt=${requestedNum + 1}` : null,
					prevTitle: prevStep?.title ?? null,
					nextTitle: nextStep?.title ?? null,
					overviewUrl
				};
			}
		}
	}

	return {
		section: SECTION_CONFIGS[post.type],
		sectionHidden: !sectionVisible,
		post: {
			...post,
			canonicalPath: contentUrlForItem(post),
			authorProfileUrl: authorProfileUrl(post.author_name),
			socialImagePath:
				post.status === 'published' && sectionVisible && !wantsDraftPreview && localSvgCoverId(post.cover_image)
					? `/social/${post.slug}.png`
					: undefined,
			markdownPath: markdownUrlForItem(post),
			folderLabel: buildFolderBreadcrumb(post.folder_id, folders),
			coverIsDrawing: Boolean(post.cover_image && drawingUploadUrls.has(post.cover_image)),
			readingMinutes: estimateReadingMinutes(post.body_md),
			bodyHtml,
			headings: rendered.headings,
			isUpdateDraftPreview: wantsDraftPreview
		},
		licenseInfo,
		complianceNotice,
		reviewOverdue,
		relatedPosts,
		backlinks,
		guideSteps,
		activeStep,
		newerPost: newerPost ? { ...newerPost, url: contentUrlForItem(newerPost) } : null,
		olderPost: olderPost ? { ...olderPost, url: contentUrlForItem(olderPost) } : null
	};
}

// Both the explicit .md routes and Accept negotiation must resolve the same public item.
export async function serveMarkdownPost(slug: string, includeDrafts: boolean, url: URL): Promise<Response> {
	const [post, visibleTypes] = await Promise.all([
		findPost(slug, includeDrafts),
		getVisibleContentTypes()
	]);
	const isPublic = post?.status === 'published' && visibleTypes.includes(post.type);
	if (!post || (!isPublic && !includeDrafts)) {
		return new Response('Inhalt nicht gefunden', {
			status: 404,
			headers: { 'Cache-Control': 'private, no-store' }
		});
	}

	const canonical = contentUrlForItem(post);
	const target = url.pathname.endsWith('.md') ? markdownUrlForItem(post) : canonical;
	const headers: Record<string, string> = isPublic
		? { 'Cache-Control': 'public, max-age=120' }
		: { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Robots-Tag': 'noindex' };
	if (url.pathname !== target) {
		return new Response(null, {
			status: isPublic ? 301 : 302,
			headers: { ...headers, Location: target + url.search }
		});
	}

	const siteUrl = getPublicSiteUrl();
	if (isPublic) headers.Link = `<${siteUrl}${canonical}>; rel="canonical"`;
	const [folders, embedCandidates] = await Promise.all([
		listFolders(),
		includeDrafts ? listAllPosts() : listPublishedPosts()
	]);
	const visibleSet = new Set<ContentType>(visibleTypes);
	const embedTargets = includeDrafts
		? embedCandidates
		: embedCandidates.filter((p) => visibleSet.has(p.type));
	const folderPath = buildFolderBreadcrumb(post.folder_id, folders) || null;
	return markdownResponse(
		formatPostAsMarkdown(post, siteUrl, {
			folderPath,
			embedTargets,
			allowDraftEmbeds: includeDrafts
		}),
		headers
	);
}
