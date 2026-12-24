import sanitizeHtml from 'sanitize-html';
import {
	contentUrlForItem,
	getEditablePostFields,
	hasUpdateDraft,
	isReviewOverdue,
	typeFromSectionSegment,
	validateContentRecord,
	type ContentType,
	type EditablePostFields
} from '#lib/contentModel';
import { excerptHints, relatedProblem, slugHints, tagKey, titleHints } from '#lib/metadataRules';
import type {
	ExternalLinkCheckResult,
	SiteCheckFinding,
	SiteCheckPost,
	SiteCheckResult
} from '#lib/siteCheck';
import { isVagueLinkText, isWebUrl, sourceHints, sourceUrls } from '#lib/sources';
import { getPublicSiteUrl } from './agentMarkdown';
import {
	getVisibleContentTypes,
	listAllPosts,
	listAssetPaths,
	listConfiguredTopics,
	listFolders,
	type Folder,
	type Post
} from './db';
import { checkExternalLinks, linkKey, type RequestHead } from './externalLinks';
import { findLinkProblems } from './linking';
import { renderMarkdownWithHeadings } from './markdown';

const RULES = {
	required: 'Pflichtfelder sind ausgefüllt und gültig.',
	slug: 'Slugs sind kurz und sprechend.',
	title: 'Titel sind kurz und sachlich.',
	excerpt: 'Kurzbeschreibungen fassen den Inhalt in 1 bis 2 Sätzen zusammen.',
	unique: 'Titel und Kurzbeschreibung gibt es nur einmal.',
	topic: 'Themen stammen aus der Themenliste.',
	tags: 'Jeder Tag hat nur eine Schreibweise.',
	links: 'Verknüpfungen führen zu anderen veröffentlichten Beiträgen.',
	sources: 'Quellen nennen Titel, Herausgeber und eine saubere Adresse, jede nur einmal.',
	linkText: 'Linktexte sagen, wohin der Link führt.',
	internal: 'Interne Links führen zu einer erreichbaren Seite.',
	alt: 'Bilder haben einen Alternativtext.',
	review: 'Inhalte werden im Prüfintervall überprüft.',
	external: 'Externe Links sind erreichbar.'
} as const;

/** First path segments outside the content sections. A test compares them with the routes. */
export const OTHER_PUBLIC_PATHS: ReadonlySet<string> = new Set([
	'about',
	'cms',
	'datenschutz',
	'healthz',
	'impressum',
	'kontakt',
	'llms-full.txt',
	'llms.txt',
	'mcp',
	'partnerhinweise',
	'robots.txt',
	'rss.xml',
	'sitemap.xml',
	'social',
	'stats',
	'suche',
	'apple-touch-icon.png',
	'favicon.ico',
	'favicon.svg',
	'og-default.png'
]);
const ASSET_PATHS = new Set(['downloads', 'rules', 'uploads']);

interface BodyLink {
	href: string;
	text: string;
	hasImage: boolean;
}

/** Reads links and images from the rendered text, so raw HTML and Markdown count alike. */
function inspectBody(markdown: string) {
	const { html, headings } = renderMarkdownWithHeadings(markdown);
	const links: BodyLink[] = [];
	const imagesWithoutAlt: string[] = [];
	sanitizeHtml(html, {
		allowedTags: ['a', 'img'],
		allowedAttributes: { a: ['href', 'class'], img: ['src', 'alt'] },
		exclusiveFilter: ({ tag, attribs, text, mediaChildren }) => {
			if (tag === 'a' && attribs.href && attribs.class !== 'heading-anchor') {
				links.push({ href: attribs.href, text: text.trim(), hasImage: mediaChildren.length > 0 });
			}
			if (tag === 'img' && !attribs.alt?.trim()) imagesWithoutAlt.push(attribs.src ?? '');
			return false;
		}
	});
	return { links, imagesWithoutAlt, anchors: new Set(headings.map(({ id }) => id)) };
}

export interface SiteCheckContext {
	posts: Post[];
	folders: Folder[];
	topics: string[];
	visibleTypes: ContentType[];
	assetPaths: ReadonlySet<string>;
	siteUrl: string;
	now?: Date;
}

const siteHost = (url: URL) => url.host.replace(/^www\./, '');

function resolveLink(href: string, post: Pick<Post, 'type' | 'slug'>, siteUrl: string): URL | null {
	const base = `${siteUrl}${contentUrlForItem(post)}`;
	return URL.canParse(href, base) ? new URL(href, base) : null;
}

function decodePath(pathname: string): string {
	try {
		return decodeURIComponent(pathname);
	} catch {
		return pathname;
	}
}

/** Other entries that share a value, by normalised value. */
function groupBy(entries: Array<{ post: Post; value: string }>): Map<string, Post[]> {
	const groups = new Map<string, Post[]>();
	for (const { post, value } of entries) {
		const key = value.replace(/\s+/g, ' ').trim().toLowerCase();
		if (key) groups.set(key, [...(groups.get(key) ?? []), post]);
	}
	return groups;
}

/** The most used spelling per tag, ties resolved alphabetically so that every run agrees. */
function preferredTags(allTags: string[]): Map<string, string> {
	const counts = new Map<string, number>();
	for (const tag of allTags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
	const preferred = new Map<string, string>();
	const byUse = [...counts].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));
	for (const [tag] of byUse) if (!preferred.has(tagKey(tag))) preferred.set(tagKey(tag), tag);
	return preferred;
}

/** Checks every post against the shared rules. Reads only, and needs neither AI nor network. */
export function checkPosts(context: SiteCheckContext): SiteCheckPost[] {
	const { posts, folders, visibleTypes, assetPaths, siteUrl } = context;
	const now = context.now ?? new Date();
	const checked = posts.map((post) => ({ post, fields: getEditablePostFields(post) }));

	const folderNames = new Map(folders.map((f) => [f.id, f.name]));
	const topicNames = new Set(context.topics.map((t) => t.trim().toLowerCase()));
	const titles = groupBy(checked.map(({ post, fields }) => ({ post, value: fields.title })));
	const excerpts = groupBy(checked.map(({ post, fields }) => ({ post, value: fields.excerpt })));
	const tagSpelling = preferredTags(checked.flatMap(({ fields }) => fields.tags));
	const bySlug = new Map<string, Post>();
	for (const post of posts) for (const old of post.old_slugs ?? []) bySlug.set(old, post);
	for (const post of posts) bySlug.set(post.slug, post);
	const linkProblems = Map.groupBy(
		findLinkProblems(
			checked.map(({ post, fields }) => ({
				...fields,
				slug: post.slug,
				status: post.status,
				old_slugs: post.old_slugs
			}))
		),
		({ slug }) => slug
	);

	function deadInternalLink(url: URL, from: Post): string | null {
		const path = decodePath(url.pathname);
		const [section, slug, ...rest] = path.split('/').filter(Boolean);
		if (!section || OTHER_PUBLIC_PATHS.has(section)) return null;
		if (ASSET_PATHS.has(section)) return assetPaths.has(path) ? null : 'Die Datei gibt es nicht';
		const type = typeFromSectionSegment(section);
		if (!type || rest.length > 0) return 'Die Seite gibt es nicht';
		if (!slug) return visibleTypes.includes(type) ? null : 'Der Bereich ist ausgeblendet';
		const target = bySlug.get(slug.replace(/\.md$/, ''));
		if (!target) return 'Den Beitrag gibt es nicht';
		if (target.id === from.id) return null;
		if (target.status !== 'published') return 'Der Beitrag ist nicht veröffentlicht';
		return visibleTypes.includes(target.type) ? null : 'Der Bereich des Beitrags ist ausgeblendet';
	}

	function checkOne(post: Post, fields: EditablePostFields): SiteCheckFinding[] {
		const findings = new Map<string, SiteCheckFinding>();
		const add = (
			severity: SiteCheckFinding['severity'],
			field: string,
			problem: string,
			rule: keyof typeof RULES
		) => findings.set(`${field}\n${problem}`, { severity, field, problem, rule: RULES[rule] });
		const hint = (field: string, problem: string, rule: keyof typeof RULES) =>
			add('hint', field, problem, rule);
		const isPublished = post.status === 'published';

		const record = validateContentRecord(
			{
				...fields,
				status: post.status,
				author: post.author_name,
				folder: fields.folder_id === null ? null : folderNames.get(fields.folder_id)
			},
			{ validTopics: context.topics }
		);
		for (const { field, reason } of record.errors) {
			add('error', field, reason, field === 'topic' && fields.topic.trim() ? 'topic' : 'required');
		}
		for (const { field, reason } of record.warnings) hint(field, reason, 'required');
		const reported = new Set(record.errors.map(({ field }) => field));

		if (!fields.title.trim() && !reported.has('title')) hint('title', 'Der Titel fehlt.', 'title');
		for (const text of titleHints(fields.title)) hint('title', text, 'title');
		if (fields.type !== 'glossar') {
			if (!fields.excerpt.trim() && !reported.has('excerpt')) {
				hint('excerpt', 'Die Kurzbeschreibung fehlt.', 'excerpt');
			}
			for (const text of excerptHints(fields.excerpt)) hint('excerpt', text, 'excerpt');
		}
		for (const text of slugHints(post.slug, fields.type)) hint('slug', text, 'slug');

		const reportTwins = (field: 'title' | 'excerpt', groups: Map<string, Post[]>) => {
			const key = fields[field].replace(/\s+/g, ' ').trim().toLowerCase();
			const twins = (groups.get(key) ?? []).filter(({ id }) => id !== post.id);
			if (twins.length === 0) return;
			const more = twins.length > 3 ? ` und ${twins.length - 3} weitere` : '';
			hint(field, `Steht genauso in ${twins.slice(0, 3).map(contentUrlForItem).join(', ')}${more}.`, 'unique');
		};
		reportTwins('title', titles);
		reportTwins('excerpt', excerpts);

		const topic = fields.topic.trim().toLowerCase();
		if (!isPublished && topic && topicNames.size > 0 && !topicNames.has(topic)) {
			hint('topic', `Das Thema „${fields.topic}“ steht nicht in der Themenliste.`, 'topic');
		}
		for (const tag of fields.tags) {
			const preferred = tagSpelling.get(tagKey(tag));
			if (preferred && preferred !== tag) {
				hint('tags', `„${tag}“ heißt in anderen Beiträgen „${preferred}“.`, 'tags');
			}
		}

		for (const { field, reason, kind } of linkProblems.get(post.slug) ?? []) {
			add(kind === 'unknown' ? 'error' : 'hint', field, reason, 'links');
		}
		if (fields.related.includes(post.slug)) {
			hint('related', relatedProblem(post.slug, post.slug, bySlug) ?? '', 'links');
		}

		sourceHints(fields.sources).forEach((hints, i) => {
			for (const text of hints) hint('sources', `Quelle ${i + 1}: ${text}`, 'sources');
		});

		const body = inspectBody(fields.body_md);
		for (const { href, text, hasImage } of body.links) {
			const url = resolveLink(href, post, siteUrl);
			if (!url || !/^https?:$/.test(url.protocol)) continue;
			if (!text && !hasImage) hint('body_md', `Link ohne Linktext: ${href}`, 'linkText');
			else if (isWebUrl(text) || /^www\.\S+$/i.test(text)) {
				hint('body_md', `Nackte Adresse statt Linktext: ${href}`, 'linkText');
			} else if (isVagueLinkText(text)) {
				hint('body_md', `Der Linktext „${text}“ sagt nicht, wohin er führt: ${href}`, 'linkText');
			}
			if (siteHost(url) !== siteHost(new URL(siteUrl))) continue;
			if (href.startsWith('#')) {
				if (href.length > 1 && !body.anchors.has(decodePath(href.slice(1)))) {
					add('error', 'body_md', `Den Abschnitt gibt es nicht: ${href}`, 'internal');
				}
				continue;
			}
			const dead = deadInternalLink(url, post);
			if (dead) add(isPublished ? 'error' : 'hint', 'body_md', `${dead}: ${href}`, 'internal');
		}
		for (const src of body.imagesWithoutAlt) {
			hint('body_md', `Bild ohne Alternativtext: ${src}`, 'alt');
		}

		if (isPublished && isReviewOverdue(fields.reviewed_at, fields.review_interval, now)) {
			hint('reviewed_at', `Die Prüfung vom ${fields.reviewed_at} ist abgelaufen.`, 'review');
		}
		return [...findings.values()].sort((a, b) => a.severity.localeCompare(b.severity));
	}

	return checked.map(({ post, fields }) => ({
		...identify(post, fields.title),
		checked_version: hasUpdateDraft(post)
			? 'update_draft'
			: post.status === 'published'
				? 'live'
				: 'draft',
		findings: checkOne(post, fields)
	}));
}

const identify = (post: Post, title: string) => ({
	id: post.id,
	slug: post.slug,
	title: title.trim() || post.slug,
	type: post.type,
	status: post.status
});

export interface SiteCheckScope {
	postId?: number;
	onlyPublished?: boolean;
}

function inScope(posts: Post[], { postId, onlyPublished }: SiteCheckScope): Post[] {
	if (postId !== undefined) {
		const post = posts.find(({ id }) => id === postId);
		if (!post) throw new Error(`Beitrag ${postId} nicht gefunden.`);
		return [post];
	}
	return onlyPublished ? posts.filter(({ status }) => status === 'published') : posts;
}

const reportable = (posts: SiteCheckPost[], { postId }: SiteCheckScope) =>
	posts.filter(({ id, findings }) => findings.length > 0 || id === postId);

/** Always compares with all posts, so a single-post check finds the same as the full run. */
export async function runSiteCheck(scope: SiteCheckScope = {}): Promise<SiteCheckResult> {
	const [posts, folders, topics, visibleTypes, assetPaths] = await Promise.all([
		listAllPosts(),
		listFolders(),
		listConfiguredTopics(),
		getVisibleContentTypes(),
		listAssetPaths()
	]);
	const ids = new Set(inScope(posts, scope).map(({ id }) => id));
	const checked = checkPosts({
		posts,
		folders,
		topics: topics.map(({ name }) => name),
		visibleTypes,
		assetPaths,
		siteUrl: getPublicSiteUrl()
	}).filter(({ id }) => ids.has(id));
	return { checked_posts: ids.size, posts: reportable(checked, scope) };
}

/** Links of the live version only: a request for a draft's link would reveal the draft. */
function externalLinksOf(post: Post, siteUrl: string): string[] {
	const site = siteHost(new URL(siteUrl));
	const urls = [
		...inspectBody(post.body_md).links.map(({ href }) => href).filter(isWebUrl),
		...post.sources.flatMap(sourceUrls)
	].map((href) => new URL(href));
	return [...new Set(urls.filter((url) => siteHost(url) !== site).map(linkKey))];
}

export async function runExternalLinkCheck(
	scope: SiteCheckScope = {},
	requestHead?: RequestHead
): Promise<ExternalLinkCheckResult> {
	const siteUrl = getPublicSiteUrl();
	const posts = inScope(await listAllPosts(), scope)
		.filter(({ status }) => status === 'published')
		.map((post) => ({ post, links: externalLinksOf(post, siteUrl) }));
	const results = await checkExternalLinks(posts.flatMap(({ links }) => links), requestHead);
	const byUrl = new Map(results.map((result) => [result.url, result]));
	const checked = posts.map(({ post, links }): SiteCheckPost => ({
		...identify(post, post.title),
		checked_version: 'live',
		findings: links
			.flatMap((link): SiteCheckFinding[] => {
				const result = byUrl.get(link);
				if (!result || result.state === 'ok') return [];
				return [
					{
						severity: result.state === 'broken' ? 'error' : 'hint',
						field: 'body_md',
						problem: `${link}: ${result.reason}`,
						rule: RULES.external
					}
				];
			})
			.sort((a, b) => a.severity.localeCompare(b.severity))
	}));
	return {
		checked_posts: posts.length,
		checked_links: results.length,
		posts: reportable(checked, scope)
	};
}
