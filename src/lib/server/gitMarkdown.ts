import crypto from 'node:crypto';
import { isValidSlug, slugify } from '#lib/slug';
import { normalizeTags } from '#lib/tags';
import {
	CONTENT_TYPES,
	defaultLicenseForType,
	isContentType,
	normalizeAiAssist,
	normalizeContentMeta,
	normalizeContentStatus,
	normalizeContentType,
	normalizeReviewedAt,
	normalizeSlugList,
	normalizeStringList,
	parseReviewInterval,
	type AiAssistLevel,
	type CmsTemplateInput,
	type CmsTemplateRecord,
	type ContentMeta,
	type ContentStatus,
	type ContentType,
	type SectionVisibilityMap
} from '#lib/contentModel';
import { ALLOWED_DOWNLOAD_EXTENSIONS, sanitizeCoverImageUrl, sanitizeDownloadUrl } from './security';

export const TOPICS_CONFIG_GIT_PATH = 'topics.json';
export const SECTIONS_CONFIG_GIT_PATH = 'sections.json';

export interface ParsedFolderSegment {
	slug: string;
	name: string;
}

export interface ParsedGitPost {
	path: string;
	slug: string;
	title: string;
	type: ContentType;
	rawType?: string;
	excerpt: string;
	body_md: string;
	topic?: string;
	tags: string[];
	hasTagsField: boolean;
	status: ContentStatus;
	rawStatus?: string;
	folderSegments: ParsedFolderSegment[];
	frontmatterFolder?: string;
	author_name?: string;
	author_handle?: string;
	cover_image: string | null;
	hasCoverImageField: boolean;
	cover_caption: string | null;
	hasCoverCaptionField: boolean;
	reviewed_at: string | null;
	rawReviewedAt?: string;
	review_interval: string | null;
	rawReviewInterval?: string;
	license: string;
	explicitLicense?: string;
	related: string[];
	hasRelatedField: boolean;
	sources: string[];
	hasSourcesField: boolean;
	old_slugs: string[];
	hasOldSlugsField: boolean;
	ai_assist: AiAssistLevel | null;
	rawAiAssist?: string;
	meta: ContentMeta;
}

export interface GitHubPushChanges {
	matched: boolean;
	skippedCmsOnly: boolean;
	reason?: string;
	upsertPaths: string[];
	removedPaths: string[];
	upsertAssetPaths: string[];
	removedAssetPaths: string[];
	upsertTemplatePaths: string[];
	removedTemplatePaths: string[];
	topicsChanged: boolean;
	sectionsChanged: boolean;
	commitAuthorName?: string;
	commitAuthorHandle?: string;
	headCommitUrl?: string | null;
}

/**
 * Returns true only for safe relative Markdown paths managed by Git sync
 * (`posts/.../*.md` or `drafts/.../*.md`), rejecting traversal or hidden segments.
 */
export function isManagedGitMarkdownPath(filePath: string): boolean {
	if (!filePath || filePath.startsWith('/') || filePath.includes('\\')) return false;
	if (!filePath.endsWith('.md')) return false;
	const segments = filePath.split('/');
	if (segments.length < 2) return false;
	if (segments[0] !== 'posts' && segments[0] !== 'drafts') return false;
	return segments.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..' && !seg.startsWith('.'));
}

/**
 * Returns true for safe downloadable/rule asset files under `downloads/` or `rules/` in the content repo.
 */
export function isManagedGitAssetPath(filePath: string): boolean {
	if (!filePath || filePath.startsWith('/') || filePath.includes('\\')) return false;
	const segments = filePath.split('/');
	if (segments.length < 2) return false;
	if (segments[0] !== 'downloads' && segments[0] !== 'rules') return false;
	if (!segments.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..' && !seg.startsWith('.'))) {
		return false;
	}
	const fileName = segments[segments.length - 1].toLowerCase();
	const dot = fileName.lastIndexOf('.');
	if (dot === -1) return false;
	return ALLOWED_DOWNLOAD_EXTENSIONS.has(fileName.slice(dot));
}

export function isManagedGitTemplatePath(filePath: string): boolean {
	if (!filePath || filePath.startsWith('/') || filePath.includes('\\')) return false;
	if (!filePath.endsWith('.md')) return false;
	const segments = filePath.split('/');
	if (segments.length !== 2 || segments[0] !== 'cms-templates') return false;
	const file = segments[1];
	return file.length > 3 && file !== '.md' && !file.startsWith('.') && !file.includes('..');
}

export function formatSectionsConfigJson(settings: SectionVisibilityMap): string {
	return `${JSON.stringify({ sections: settings }, null, 2)}\n`;
}

export function parseSectionsConfigJson(raw: string): Partial<Record<ContentType, boolean>> | null {
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!parsed || typeof parsed !== 'object') return null;
		const root =
			(parsed as { sections?: unknown }).sections && typeof (parsed as { sections?: unknown }).sections === 'object'
				? ((parsed as { sections: Record<string, unknown> }).sections)
				: (parsed as Record<string, unknown>);
		const out: Partial<Record<ContentType, boolean>> = {};
		let matched = false;
		for (const type of CONTENT_TYPES) {
			if (typeof root[type] === 'boolean') {
				out[type] = root[type];
				matched = true;
			}
		}
		return matched ? out : null;
	} catch {
		return null;
	}
}

export function formatTopicsConfigJson(topicNames: string[]): string {
	return `${JSON.stringify({ topics: topicNames }, null, 2)}\n`;
}

export function parseTopicsConfigJson(raw: string): string[] | null {
	try {
		const parsed = JSON.parse(raw) as unknown;
		let list: unknown[] | null = null;
		if (Array.isArray(parsed)) {
			list = parsed;
		} else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { topics?: unknown }).topics)) {
			list = (parsed as { topics: unknown[] }).topics;
		}
		if (!list) return null;
		const out: string[] = [];
		const seen = new Set<string>();
		for (const item of list) {
			const name =
				typeof item === 'string'
					? item.trim()
					: item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string'
						? (item as { name: string }).name.trim()
						: '';
			if (!name || seen.has(name.toLowerCase())) continue;
			seen.add(name.toLowerCase());
			out.push(name);
		}
		return out;
	} catch {
		return null;
	}
}

/**
 * Constant-time verification of GitHub's `X-Hub-Signature-256` webhook header.
 */
export function verifyGitHubWebhookSignature(
	secret: string,
	rawBody: string,
	signatureHeader: string | null
): boolean {
	const trimmedSecret = secret.trim();
	if (!trimmedSecret || !signatureHeader) return false;
	const header = signatureHeader.trim();
	if (!header.startsWith('sha256=')) return false;

	const expected = `sha256=${crypto.createHmac('sha256', trimmedSecret).update(rawBody, 'utf8').digest('hex')}`;
	const expectedBuf = Buffer.from(expected, 'utf8');
	const actualBuf = Buffer.from(header, 'utf8');
	if (expectedBuf.length !== actualBuf.length) return false;
	return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function parseYamlScalar(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed) return '';
	if (trimmed === 'null' || trimmed === '~') return '';

	if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
		try {
			const parsed = JSON.parse(trimmed);
			return typeof parsed === 'string' ? parsed : String(parsed ?? '');
		} catch {
			return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
		}
	}

	if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
		return trimmed.slice(1, -1).replace(/''/g, "'");
	}

	return trimmed;
}

function splitFrontmatter(raw: string): { fields: Map<string, string>; body: string } {
	const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
	const fields = new Map<string, string>();

	if (!normalized.startsWith('---\n') && normalized !== '---') {
		return { fields, body: normalized };
	}

	const lines = normalized.split('\n');
	let closingIdx = -1;
	for (let i = 1; i < lines.length; i++) {
		if (lines[i].trim() === '---' || lines[i].trim() === '...') {
			closingIdx = i;
			break;
		}
	}

	if (closingIdx === -1) {
		return { fields, body: normalized };
	}

	const fmLines = lines.slice(1, closingIdx);
	for (let i = 0; i < fmLines.length; i++) {
		const line = fmLines[i];
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;

		const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
		if (!match) continue;
		const key = match[1].toLowerCase();
		const rest = match[2].trim();

		// Basic YAML block scalar (`|` or `>`) support for hand-written frontmatter
		if (rest === '|' || rest === '|-' || rest === '>' || rest === '>-') {
			const folded = rest.startsWith('>');
			const blockLines: string[] = [];
			while (i + 1 < fmLines.length && (/^\s+/.test(fmLines[i + 1]) || fmLines[i + 1].trim() === '')) {
				i += 1;
				blockLines.push(fmLines[i].replace(/^\s+/, ''));
			}
			const joined = folded ? blockLines.join(' ').replace(/\s+/g, ' ').trim() : blockLines.join('\n').trim();
			fields.set(key, joined);
			continue;
		}

		// Basic YAML sequence (`key:\n  - a\n  - b`) support for lists
		if (rest === '' && i + 1 < fmLines.length && /^\s*-\s+/.test(fmLines[i + 1])) {
			const listItems: string[] = [];
			while (i + 1 < fmLines.length && /^\s*-\s+/.test(fmLines[i + 1])) {
				i += 1;
				const rawItem = fmLines[i].replace(/^\s*-\s+/, '');
				const scalar = parseYamlScalar(rawItem);
				if (scalar) listItems.push(scalar);
			}
			fields.set(key, JSON.stringify(listItems));
			continue;
		}

		if (rest.startsWith('[') && rest.endsWith(']')) {
			fields.set(key, rest);
			continue;
		}

		fields.set(key, parseYamlScalar(rest));
	}

	const body = lines.slice(closingIdx + 1).join('\n');
	return { fields, body };
}

function humanizeSlug(slug: string): string {
	return slug
		.split('-')
		.filter(Boolean)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(' ');
}

function normalizeCoverImage(raw: string | undefined, siteUrl?: string): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;
	if (siteUrl) {
		const cleanSite = siteUrl.replace(/\/+$/, '');
		if (trimmed.startsWith(`${cleanSite}/uploads/`)) {
			const rel = trimmed.slice(cleanSite.length);
			return sanitizeCoverImageUrl(rel);
		}
	}
	return sanitizeCoverImageUrl(trimmed);
}

function resolveFolderSegments(pathFolderSlugs: string[], frontmatterFolder?: string): ParsedFolderSegment[] {
	if (pathFolderSlugs.length === 0) {
		if (!frontmatterFolder) return [];
		return frontmatterFolder
			.split('/')
			.map((s) => s.trim())
			.filter(Boolean)
			.map((name) => ({ slug: slugify(name) || 'ordner', name }));
	}
	const fmNames = frontmatterFolder
		? frontmatterFolder
				.split('/')
				.map((s) => s.trim())
				.filter(Boolean)
		: [];

	const fmMatchesPath =
		fmNames.length === pathFolderSlugs.length &&
		fmNames.every((name, idx) => slugify(name) === slugify(pathFolderSlugs[idx]));

	return pathFolderSlugs.map((rawSeg, idx) => {
		const segSlug = slugify(rawSeg) || 'ordner';
		const segName = fmMatchesPath ? fmNames[idx] : humanizeSlug(segSlug) || rawSeg;
		return { slug: segSlug, name: segName };
	});
}

/**
 * Parses a Markdown file from the content Git repository into a normalized CMS payload.
 * Handles both CMS-exported files (with `# Title` and `> Excerpt` preamble) and hand-written Markdown.
 */
export function parseGitMarkdownFile(
	filePath: string,
	rawContent: string,
	options: { siteUrl?: string } = {}
): ParsedGitPost {
	if (!isManagedGitMarkdownPath(filePath)) {
		throw new Error(`Ungültiger Git-Artikelpfad: ${filePath}`);
	}

	const segments = filePath.split('/');
	const root = segments[0] as 'posts' | 'drafts';
	const fileName = segments[segments.length - 1];
	const pathFolderSlugs = segments.slice(1, -1);
	const fileStem = fileName.replace(/\.md$/i, '');

	const { fields, body: rawBody } = splitFrontmatter(rawContent);

	let body = rawBody.replace(/^\n+/, '');
	let title = (fields.get('title') || '').trim();
	const excerpt = (fields.get('excerpt') || '').trim();

	// Strip leading `# Heading` (always added by CMS export; also acts as title fallback for raw Markdown)
	const leadingH1 = /^#\s+(.+?)\s*(?:\n+|$)/.exec(body);
	if (leadingH1) {
		const h1Text = leadingH1[1].trim();
		if (!title) {
			title = h1Text;
		}
		if (h1Text === title || !fields.has('title')) {
			body = body.slice(leadingH1[0].length).replace(/^\n+/, '');
		}
	}

	// Strip duplicated leading `> Excerpt` blockquote added by CMS export
	if (excerpt) {
		const leadingQuote = /^>\s*(.+?)\s*(?:\n+|$)/.exec(body);
		if (leadingQuote && leadingQuote[1].trim() === excerpt) {
			body = body.slice(leadingQuote[0].length).replace(/^\n+/, '');
		}
	}

	const stemSlug = slugify(fileStem);
	const fmSlug = slugify(fields.get('slug') || '');
	const titleSlug = slugify(title);
	const slug = isValidSlug(stemSlug)
		? stemSlug
		: isValidSlug(fmSlug)
			? fmSlug
			: isValidSlug(titleSlug)
				? titleSlug
				: stemSlug || fmSlug || titleSlug || 'beitrag';

	if (!title) {
		title = humanizeSlug(slug) || 'Ohne Titel';
	}

	const rawType = fields.get('type')?.trim() || undefined;
	const type = normalizeContentType(rawType);

	const rawStatus = fields.get('status')?.trim() || undefined;
	let status: ContentStatus;
	if (root === 'posts') {
		status = rawStatus ? normalizeContentStatus(rawStatus) : 'published';
	} else {
		status = rawStatus?.toLowerCase() === 'review' ? 'review' : 'draft';
	}

	const topic = fields.has('topic') ? fields.get('topic')?.trim() || undefined : undefined;
	const hasTagsField = fields.has('tags');
	const tags = hasTagsField ? normalizeTags(fields.get('tags')) : [];
	const authorName = fields.get('author')?.trim() || undefined;
	const authorHandle = fields.get('author_handle')?.trim() || undefined;

	const hasCoverImageField = fields.has('cover_image');
	const coverImage = hasCoverImageField
		? normalizeCoverImage(fields.get('cover_image'), options.siteUrl)
		: null;

	const hasCoverCaptionField = fields.has('cover_caption');
	const coverCaption = hasCoverCaptionField ? fields.get('cover_caption')?.trim() || null : null;

	const frontmatterFolder = fields.get('folder')?.trim() || undefined;
	const folderSegments = resolveFolderSegments(pathFolderSlugs, frontmatterFolder);

	const rawReviewedAt = fields.get('reviewed_at')?.trim() || undefined;
	const reviewedAt = normalizeReviewedAt(rawReviewedAt);

	const rawReviewInterval = fields.get('review_interval')?.trim() || undefined;
	const reviewInterval = parseReviewInterval(rawReviewInterval)?.normalized ?? null;

	const explicitLicense = fields.get('license')?.trim() || undefined;
	const license = explicitLicense || defaultLicenseForType(type);

	const hasRelatedField = fields.has('related');
	const related = hasRelatedField ? normalizeSlugList(fields.get('related')) : [];

	const hasSourcesField = fields.has('sources');
	const sources = hasSourcesField ? normalizeStringList(fields.get('sources'), 40) : [];

	const hasOldSlugsField = fields.has('old_slugs');
	const oldSlugs = normalizeSlugList(fields.get('old_slugs')).filter((s) => s !== slug);

	const rawAiAssist = fields.get('ai_assist')?.trim() || undefined;
	const aiAssist = normalizeAiAssist(rawAiAssist);

	const rawDownload = fields.get('download')?.trim() || undefined;
	const safeDownload = rawDownload ? sanitizeDownloadUrl(rawDownload) ?? undefined : undefined;

	const meta = normalizeContentMeta({
		short: fields.get('short'),
		aliases: fields.get('aliases'),
		en_term: fields.get('en_term'),
		data_sources: fields.get('data_sources'),
		mitre_attack: fields.get('mitre_attack'),
		severity: fields.get('severity'),
		maturity: fields.get('maturity'),
		false_positives: fields.get('false_positives'),
		format: fields.get('format'),
		rule_file: fields.get('rule_file'),
		tested_with: fields.get('tested_with'),
		download: safeDownload,
		audience: fields.get('audience'),
		steps: fields.get('steps'),
		estimated_time: fields.get('estimated_time')
	});

	return {
		path: filePath,
		slug,
		title,
		type,
		rawType,
		excerpt,
		body_md: body.trim(),
		topic,
		tags,
		hasTagsField,
		status,
		rawStatus,
		folderSegments,
		frontmatterFolder,
		author_name: authorName,
		author_handle: authorHandle,
		cover_image: coverImage,
		hasCoverImageField,
		cover_caption: coverCaption,
		hasCoverCaptionField,
		reviewed_at: reviewedAt,
		rawReviewedAt,
		review_interval: reviewInterval,
		rawReviewInterval,
		license,
		explicitLicense,
		related,
		hasRelatedField,
		sources,
		hasSourcesField,
		old_slugs: oldSlugs,
		hasOldSlugsField,
		ai_assist: aiAssist,
		rawAiAssist,
		meta
	};
}

export function parseGitTemplateFile(
	filePath: string,
	rawContent: string
): CmsTemplateInput & { slug: string; meta: ContentMeta } {
	const { fields, body } = splitFrontmatter(rawContent);
	const stem = filePath.split('/').pop()?.replace(/\.md$/i, '') || 'vorlage';
	const stemSlug = slugify(stem) || 'vorlage';
	const fmSlug = slugify(fields.get('slug') || '');
	const slug = isValidSlug(stemSlug) ? stemSlug : isValidSlug(fmSlug) ? fmSlug : 'vorlage';
	const name = (fields.get('name') || fields.get('title') || humanizeSlug(slug)).trim() || 'Neue Vorlage';
	const description = (fields.get('description') || '').trim();
	const type = normalizeContentType(fields.get('type'));
	const topic = fields.get('topic')?.trim() || undefined;
	const tags = fields.has('tags') ? normalizeTags(fields.get('tags')) : [];
	const reviewInterval = parseReviewInterval(fields.get('review_interval'))?.normalized ?? null;
	const license = fields.get('license')?.trim() || defaultLicenseForType(type);
	const rawDownload = fields.get('download')?.trim() || undefined;
	const safeDownload = rawDownload ? sanitizeDownloadUrl(rawDownload) ?? undefined : undefined;
	const meta = normalizeContentMeta({
		short: fields.get('short'),
		aliases: fields.get('aliases'),
		en_term: fields.get('en_term'),
		data_sources: fields.get('data_sources'),
		mitre_attack: fields.get('mitre_attack'),
		severity: fields.get('severity'),
		maturity: fields.get('maturity'),
		false_positives: fields.get('false_positives'),
		format: fields.get('format'),
		rule_file: fields.get('rule_file'),
		tested_with: fields.get('tested_with'),
		download: safeDownload,
		audience: fields.get('audience'),
		steps: fields.get('steps'),
		estimated_time: fields.get('estimated_time')
	});
	return {
		slug,
		name,
		description,
		type,
		topic,
		tags,
		review_interval: reviewInterval,
		license,
		meta,
		body_md: body.trim()
	};
}

export function formatTemplateForGit(tpl: CmsTemplateRecord): string {
	const esc = (v: string) => JSON.stringify(v);
	const escArr = (arr: string[]) => `[${arr.map(esc).join(', ')}]`;
	const lines = [
		'---',
		`name: ${esc(tpl.name)}`,
		`slug: ${esc(tpl.slug)}`,
		`type: ${esc(tpl.type)}`,
		`topic: ${esc(tpl.topic)}`
	];
	if (tpl.description) lines.push(`description: ${esc(tpl.description)}`);
	if (tpl.tags.length > 0) lines.push(`tags: ${escArr(tpl.tags)}`);
	if (tpl.review_interval) lines.push(`review_interval: ${esc(tpl.review_interval)}`);
	if (tpl.license) lines.push(`license: ${esc(tpl.license)}`);

	const m = tpl.meta ?? {};
	if (m.short) lines.push(`short: ${esc(m.short)}`);
	if (m.aliases?.length) lines.push(`aliases: ${escArr(m.aliases)}`);
	if (m.en_term) lines.push(`en_term: ${esc(m.en_term)}`);
	if (m.data_sources?.length) lines.push(`data_sources: ${escArr(m.data_sources)}`);
	if (m.mitre_attack?.length) lines.push(`mitre_attack: ${escArr(m.mitre_attack)}`);
	if (m.severity) lines.push(`severity: ${esc(m.severity)}`);
	if (m.maturity) lines.push(`maturity: ${esc(m.maturity)}`);
	if (m.false_positives?.length) lines.push(`false_positives: ${escArr(m.false_positives)}`);
	if (m.format) lines.push(`format: ${esc(m.format)}`);
	if (m.rule_file) lines.push(`rule_file: ${esc(m.rule_file)}`);
	if (m.tested_with?.length) lines.push(`tested_with: ${escArr(m.tested_with)}`);
	if (m.download) lines.push(`download: ${esc(m.download)}`);
	if (m.audience) lines.push(`audience: ${esc(m.audience)}`);
	if (m.steps?.length) lines.push(`steps: ${escArr(m.steps)}`);
	if (m.estimated_time) lines.push(`estimated_time: ${esc(m.estimated_time)}`);

	lines.push('---', '');
	if (tpl.body_md.trim()) {
		lines.push(tpl.body_md.trim(), '');
	}
	return lines.join('\n');
}

interface GitHubCommitLike {
	message?: unknown;
	added?: unknown;
	modified?: unknown;
	removed?: unknown;
	author?: { name?: unknown; username?: unknown };
	url?: unknown;
}

interface GitHubPushPayloadLike {
	ref?: unknown;
	repository?: { full_name?: unknown };
	commits?: unknown;
	head_commit?: GitHubCommitLike;
	pusher?: { name?: unknown };
	sender?: { login?: unknown };
}

function asStringArray(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.filter((item): item is string => typeof item === 'string');
}

function isCmsCommitMessage(message: unknown): boolean {
	return typeof message === 'string' && message.trim().startsWith('cms:');
}

/**
 * Extracts managed Markdown, asset, and topics.json changes from a GitHub `push` webhook payload,
 * ignoring CMS-originated commits (`cms: ...`) to prevent sync loops.
 */
export function extractPushChanges(
	payload: unknown,
	expectedRepo: string,
	expectedBranch: string
): GitHubPushChanges {
	const empty = (
		matched: boolean,
		skippedCmsOnly: boolean,
		reason?: string
	): GitHubPushChanges => ({
		matched,
		skippedCmsOnly,
		reason,
		upsertPaths: [],
		removedPaths: [],
		upsertAssetPaths: [],
		removedAssetPaths: [],
		upsertTemplatePaths: [],
		removedTemplatePaths: [],
		topicsChanged: false,
		sectionsChanged: false
	});

	if (!payload || typeof payload !== 'object') {
		return empty(false, false, 'invalid-payload');
	}

	const data = payload as GitHubPushPayloadLike;
	const repoName = typeof data.repository?.full_name === 'string' ? data.repository.full_name.trim() : '';
	if (!repoName || repoName.toLowerCase() !== expectedRepo.trim().toLowerCase()) {
		return empty(false, false, 'repo-mismatch');
	}

	const expectedRef = `refs/heads/${expectedBranch.trim()}`;
	if (data.ref !== expectedRef) {
		return empty(false, false, 'branch-mismatch');
	}

	const commits = Array.isArray(data.commits) ? (data.commits as GitHubCommitLike[]) : [];
	if (commits.length === 0) {
		return empty(true, false, 'no-commits');
	}

	const externalCommits = commits.filter((c) => !isCmsCommitMessage(c?.message));
	if (externalCommits.length === 0) {
		return empty(true, true, 'cms-originated');
	}

	// Track the final state of each managed path across commits in chronological order
	const pathState = new Map<string, 'upsert' | 'remove'>();
	const assetState = new Map<string, 'upsert' | 'remove'>();
	const templateState = new Map<string, 'upsert' | 'remove'>();
	let topicsChanged = false;
	let sectionsChanged = false;

	for (const commit of externalCommits) {
		for (const p of asStringArray(commit.removed)) {
			if (isManagedGitMarkdownPath(p)) pathState.set(p, 'remove');
			else if (isManagedGitAssetPath(p)) assetState.set(p, 'remove');
			else if (isManagedGitTemplatePath(p)) templateState.set(p, 'remove');
		}
		for (const p of [...asStringArray(commit.added), ...asStringArray(commit.modified)]) {
			if (p === TOPICS_CONFIG_GIT_PATH) topicsChanged = true;
			else if (p === SECTIONS_CONFIG_GIT_PATH) sectionsChanged = true;
			else if (isManagedGitMarkdownPath(p)) pathState.set(p, 'upsert');
			else if (isManagedGitAssetPath(p)) assetState.set(p, 'upsert');
			else if (isManagedGitTemplatePath(p)) templateState.set(p, 'upsert');
		}
	}

	const upsertPaths: string[] = [];
	const removedPaths: string[] = [];
	for (const [filePath, state] of pathState.entries()) {
		if (state === 'upsert') upsertPaths.push(filePath);
		else removedPaths.push(filePath);
	}

	const upsertAssetPaths: string[] = [];
	const removedAssetPaths: string[] = [];
	for (const [filePath, state] of assetState.entries()) {
		if (state === 'upsert') upsertAssetPaths.push(filePath);
		else removedAssetPaths.push(filePath);
	}

	const upsertTemplatePaths: string[] = [];
	const removedTemplatePaths: string[] = [];
	for (const [filePath, state] of templateState.entries()) {
		if (state === 'upsert') upsertTemplatePaths.push(filePath);
		else removedTemplatePaths.push(filePath);
	}

	const lastExternal = externalCommits[externalCommits.length - 1];
	const commitAuthorName =
		(typeof lastExternal?.author?.name === 'string' && lastExternal.author.name.trim()) ||
		(typeof data.head_commit?.author?.name === 'string' && data.head_commit.author.name.trim()) ||
		(typeof data.pusher?.name === 'string' && data.pusher.name.trim()) ||
		(typeof data.sender?.login === 'string' && data.sender.login.trim()) ||
		undefined;

	const commitAuthorHandle =
		(typeof lastExternal?.author?.username === 'string' && lastExternal.author.username.trim()) ||
		(typeof data.head_commit?.author?.username === 'string' && data.head_commit.author.username.trim()) ||
		(typeof data.sender?.login === 'string' && data.sender.login.trim()) ||
		undefined;

	const headCommitUrl =
		typeof data.head_commit?.url === 'string'
			? data.head_commit.url
			: typeof lastExternal?.url === 'string'
				? lastExternal.url
				: null;

	return {
		matched: true,
		skippedCmsOnly: false,
		upsertPaths,
		removedPaths,
		upsertAssetPaths,
		removedAssetPaths,
		upsertTemplatePaths,
		removedTemplatePaths,
		topicsChanged,
		sectionsChanged,
		commitAuthorName,
		commitAuthorHandle,
		headCommitUrl
	};
}
