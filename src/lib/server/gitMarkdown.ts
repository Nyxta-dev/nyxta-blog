import crypto from 'node:crypto';
import { isValidSlug, slugify } from '#lib/slug';
import { normalizeTags } from '#lib/tags';
import { sanitizeCoverImageUrl } from './security';

export interface ParsedFolderSegment {
	slug: string;
	name: string;
}

export interface ParsedGitPost {
	path: string;
	slug: string;
	title: string;
	excerpt: string;
	body_md: string;
	topic?: string;
	tags: string[];
	hasTagsField: boolean;
	status: 'draft' | 'published';
	folderSegments: ParsedFolderSegment[];
	author_name?: string;
	author_handle?: string;
	cover_image: string | null;
	hasCoverImageField: boolean;
	cover_caption: string | null;
	hasCoverCaptionField: boolean;
}

export interface GitHubPushChanges {
	matched: boolean;
	skippedCmsOnly: boolean;
	reason?: string;
	upsertPaths: string[];
	removedPaths: string[];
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

		// Basic YAML sequence (`key:\n  - a\n  - b`) support for tags/lists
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
	if (pathFolderSlugs.length === 0) return [];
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
 * Parses a Markdown file from the content Git repository into a normalized CMS post payload.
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
	let excerpt = (fields.get('excerpt') || '').trim();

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

	const topic = fields.has('topic') ? fields.get('topic')?.trim() || 'Notizen' : undefined;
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

	const folderSegments = resolveFolderSegments(pathFolderSlugs, fields.get('folder'));

	return {
		path: filePath,
		slug,
		title,
		excerpt,
		body_md: body.trim(),
		topic,
		tags,
		hasTagsField,
		status: root === 'posts' ? 'published' : 'draft',
		folderSegments,
		author_name: authorName,
		author_handle: authorHandle,
		cover_image: coverImage,
		hasCoverImageField,
		cover_caption: coverCaption,
		hasCoverCaptionField
	};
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
 * Extracts managed Markdown file changes from a GitHub `push` webhook payload,
 * ignoring CMS-originated commits (`cms: ...`) to prevent sync loops.
 */
export function extractPushChanges(
	payload: unknown,
	expectedRepo: string,
	expectedBranch: string
): GitHubPushChanges {
	if (!payload || typeof payload !== 'object') {
		return { matched: false, skippedCmsOnly: false, reason: 'invalid-payload', upsertPaths: [], removedPaths: [] };
	}

	const data = payload as GitHubPushPayloadLike;
	const repoName = typeof data.repository?.full_name === 'string' ? data.repository.full_name.trim() : '';
	if (!repoName || repoName.toLowerCase() !== expectedRepo.trim().toLowerCase()) {
		return { matched: false, skippedCmsOnly: false, reason: 'repo-mismatch', upsertPaths: [], removedPaths: [] };
	}

	const expectedRef = `refs/heads/${expectedBranch.trim()}`;
	if (data.ref !== expectedRef) {
		return { matched: false, skippedCmsOnly: false, reason: 'branch-mismatch', upsertPaths: [], removedPaths: [] };
	}

	const commits = Array.isArray(data.commits) ? (data.commits as GitHubCommitLike[]) : [];
	if (commits.length === 0) {
		return { matched: true, skippedCmsOnly: false, reason: 'no-commits', upsertPaths: [], removedPaths: [] };
	}

	const externalCommits = commits.filter((c) => !isCmsCommitMessage(c?.message));
	if (externalCommits.length === 0) {
		return { matched: true, skippedCmsOnly: true, reason: 'cms-originated', upsertPaths: [], removedPaths: [] };
	}

	// Track the final state of each managed path across commits in chronological order
	const pathState = new Map<string, 'upsert' | 'remove'>();
	for (const commit of externalCommits) {
		for (const p of asStringArray(commit.removed)) {
			if (isManagedGitMarkdownPath(p)) pathState.set(p, 'remove');
		}
		for (const p of [...asStringArray(commit.added), ...asStringArray(commit.modified)]) {
			if (isManagedGitMarkdownPath(p)) pathState.set(p, 'upsert');
		}
	}

	const upsertPaths: string[] = [];
	const removedPaths: string[] = [];
	for (const [filePath, state] of pathState.entries()) {
		if (state === 'upsert') upsertPaths.push(filePath);
		else removedPaths.push(filePath);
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
		commitAuthorName,
		commitAuthorHandle,
		headCommitUrl
	};
}
