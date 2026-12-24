import type { Post } from './db';
import { contentUrlForItem, glossaryEnglishName } from '#lib/contentModel';

export interface LinkedPostSummary {
	slug: string;
	title: string;
	type: Post['type'];
	topic: string;
	excerpt: string;
	short?: string;
	url: string;
	estimated_time?: string;
}

function toSummary(post: Post): LinkedPostSummary {
	return {
		slug: post.slug,
		title: post.title,
		type: post.type,
		topic: post.topic,
		excerpt: post.excerpt || post.meta?.short || '',
		short: post.meta?.short,
		url: contentUrlForItem(post),
		estimated_time: post.meta?.estimated_time
	};
}

/** Former slugs lead to the same post, but never take precedence over a current one. */
function indexPublished(posts: Post[]): Map<string, Post> {
	const published = posts.filter((p) => p.status === 'published');
	const index = new Map<string, Post>();
	for (const p of published) for (const old of p.old_slugs ?? []) index.set(old, p);
	for (const p of published) index.set(p.slug, p);
	return index;
}

/**
 * Resolves `post.related` slugs to published posts only (never exposes drafts or review items).
 */
export function resolveRelatedPosts(post: Post, publishedPosts: Post[]): LinkedPostSummary[] {
	if (!post.related || post.related.length === 0) return [];
	const bySlug = indexPublished(publishedPosts);
	const out: LinkedPostSummary[] = [];
	const seen = new Set<string>();
	for (const slug of post.related) {
		const match = bySlug.get(slug);
		if (!match || match.slug === post.slug || seen.has(match.slug)) continue;
		seen.add(match.slug);
		out.push(toSummary(match));
	}
	return out;
}

/**
 * Finds all published posts that reference the target, also by a former slug, in `related` or `meta.steps`.
 */
export function findBacklinks(
	target: Pick<Post, 'slug' | 'old_slugs'>,
	publishedPosts: Post[]
): LinkedPostSummary[] {
	const current = new Set(publishedPosts.map((p) => p.slug));
	const names = new Set([
		target.slug,
		...(target.old_slugs ?? []).filter((old) => !current.has(old))
	]);
	const mentions = (slugs: string[] | undefined) => slugs?.some((s) => names.has(s)) ?? false;
	const out: LinkedPostSummary[] = [];
	const seen = new Set<string>();
	for (const post of publishedPosts) {
		if (post.status !== 'published') continue;
		if (post.slug === target.slug || seen.has(post.slug)) continue;
		if (mentions(post.related) || (post.type === 'leitfaden' && mentions(post.meta?.steps))) {
			seen.add(post.slug);
			out.push(toSummary(post));
		}
	}
	return out;
}

/**
 * Resolves ordered published steps for a `leitfaden`.
 * Unknown or non-published slugs are silently skipped from the public view.
 */
export function resolveGuideSteps(guide: Post, publishedPosts: Post[]): Post[] {
	const stepSlugs = guide.meta?.steps ?? [];
	if (stepSlugs.length === 0) return [];
	const bySlug = indexPublished(publishedPosts);
	const out: Post[] = [];
	const seen = new Set<string>();
	for (const slug of stepSlugs) {
		const match = bySlug.get(slug);
		if (!match || match.slug === guide.slug || seen.has(match.slug)) continue;
		seen.add(match.slug);
		out.push(match);
	}
	return out;
}

/**
 * Validates `related`, `leitfaden.steps` and `old_slugs` across synced posts,
 * returning human-readable warnings for unknown or unpublished targets and contested old slugs.
 */
export function collectLinkWarnings(
	posts: Array<{
		path?: string;
		slug: string;
		type: Post['type'];
		status: Post['status'];
		related: string[];
		meta?: Post['meta'];
		old_slugs?: string[];
	}>
): string[] {
	const warnings: string[] = [];
	const bySlug = new Map<string, { status: Post['status'] }>();
	for (const p of posts) {
		bySlug.set(p.slug, { status: p.status });
	}
	const currentSlugs = new Set(bySlug.keys());
	const oldSlugOwners = new Map<string, string>();
	for (const p of posts) {
		const label = p.path || p.slug;
		for (const old of p.old_slugs ?? []) {
			const owner = oldSlugOwners.get(old);
			if (owner) {
				warnings.push(`${label} (old_slugs): „${old}“ ist schon als alte Adresse in ${owner} eingetragen.`);
			} else if (currentSlugs.has(old)) {
				warnings.push(
					`${label} (old_slugs): „${old}“ ist die aktuelle Adresse eines anderen Beitrags und wird nicht weitergeleitet.`
				);
			} else {
				oldSlugOwners.set(old, label);
				bySlug.set(old, { status: p.status });
			}
		}
	}
	for (const p of posts) {
		const label = p.path || p.slug;
		for (const rel of p.related ?? []) {
			if (!bySlug.has(rel)) {
				warnings.push(`${label} (related): Unbekannter Slug „${rel}“.`);
			}
		}
		if (p.type === 'leitfaden') {
			for (const stepSlug of p.meta?.steps ?? []) {
				const target = bySlug.get(stepSlug);
				if (!target) {
					warnings.push(`${label} (steps): Unbekannter Schritt-Slug „${stepSlug}“.`);
				} else if (p.status === 'published' && target.status !== 'published') {
					warnings.push(
						`${label} (steps): Schritt „${stepSlug}“ ist nicht veröffentlicht (Status: ${target.status}) und wird in der Leitfaden-Ansicht übersprungen.`
					);
				}
			}
		}
	}
	return warnings;
}

// ============================================================================
// Glossary Auto-Linking (Issue #5)
// ============================================================================

const EXCLUDED_ANCESTOR_TAGS = new Set([
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'a',
	'code',
	'pre',
	'kbd',
	'samp',
	'button',
	'script',
	'style',
	'figcaption'
]);

const VOID_TAGS = new Set([
	'area',
	'base',
	'br',
	'col',
	'embed',
	'hr',
	'img',
	'input',
	'link',
	'meta',
	'param',
	'source',
	'track',
	'wbr'
]);

export function escapeRegex(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeHtmlAttr(str: string): string {
	return str
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

interface GlossaryCandidate {
	slug: string;
	attributes: string;
	term: string;
	termLower: string;
	regex: RegExp;
}

/** The card in GlossaryCard.svelte reads these and prints them as text. */
function cardAttributes(entry: Post): string {
	const values = {
		term: entry.title,
		en: glossaryEnglishName(entry),
		short: entry.meta?.short || entry.excerpt
	};
	return Object.entries(values)
		.map(([name, value]) => (value ? ` data-glossary-${name}="${escapeHtmlAttr(value)}"` : ''))
		.join('');
}

export function isWordChar(ch: string | undefined): boolean {
	if (!ch) return false;
	return /[\p{L}\p{N}_]/u.test(ch);
}

/**
 * Automatically links published glossary terms (title, aliases, en_term) inside rendered prose HTML.
 * - Links each glossary entry at most once per page
 * - Never links inside headings (h1-h6), existing links (<a>), code/pre, buttons, or figcaptions
 * - Never links a glossary entry to itself
 * - Only links published glossary entries
 */
export function autoLinkGlossaryHtml(
	html: string,
	glossaryPosts: Post[],
	currentSlug?: string
): string {
	if (!html) return html;
	const publishedGlossary = glossaryPosts.filter(
		(p) => p.type === 'glossar' && p.status === 'published' && p.slug !== currentSlug
	);
	if (publishedGlossary.length === 0) return html;

	// Build candidate list sorted longest-term-first so e.g. "Detection Engineering" matches before "Detection"
	const candidates: GlossaryCandidate[] = [];
	const seenTerms = new Set<string>();
	for (const entry of publishedGlossary) {
		const attributes = cardAttributes(entry);
		const rawTerms = [entry.title, ...(entry.meta?.aliases ?? [])];
		if (entry.meta?.en_term) rawTerms.push(entry.meta.en_term);
		for (const raw of rawTerms) {
			const term = raw.trim();
			if (term.length < 2) continue;
			const lower = term.toLowerCase();
			if (seenTerms.has(lower)) continue;
			seenTerms.add(lower);
			candidates.push({
				slug: entry.slug,
				attributes,
				term,
				termLower: lower,
				regex: new RegExp(escapeRegex(term), 'giu')
			});
		}
	}
	candidates.sort((a, b) => b.term.length - a.term.length);
	if (candidates.length === 0) return html;

	const linkedSlugs = new Set<string>();
	const tagStack: string[] = [];

	// Tokenize HTML into tags and text segments
	const tokens = html.split(/(<[^>]+>)/g);
	const output: string[] = [];

	for (const token of tokens) {
		if (!token) continue;
		if (token.startsWith('<') && token.endsWith('>')) {
			output.push(token);
			const closeMatch = /^<\/\s*([a-zA-Z0-9]+)/.exec(token);
			if (closeMatch) {
				const tagName = closeMatch[1].toLowerCase();
				const idx = tagStack.lastIndexOf(tagName);
				if (idx !== -1) tagStack.splice(idx);
				continue;
			}
			const openMatch = /^<\s*([a-zA-Z0-9]+)/.exec(token);
			if (openMatch) {
				const tagName = openMatch[1].toLowerCase();
				const selfClosing = token.endsWith('/>') || VOID_TAGS.has(tagName);
				if (!selfClosing) {
					tagStack.push(tagName);
				}
			}
			continue;
		}

		// Skip text nodes inside excluded tags
		if (tagStack.some((t) => EXCLUDED_ANCESTOR_TAGS.has(t))) {
			output.push(token);
			continue;
		}

		// Replace at most once per glossary slug, avoiding overlapping replacements within this text node
		let segments: Array<{ text: string; locked: boolean }> = [{ text: token, locked: false }];

		for (const cand of candidates) {
			if (linkedSlugs.has(cand.slug)) continue;
			let matchedThisSlug = false;
			const nextSegments: Array<{ text: string; locked: boolean }> = [];

			for (const seg of segments) {
				if (seg.locked || matchedThisSlug) {
					nextSegments.push(seg);
					continue;
				}
				cand.regex.lastIndex = 0;
				let match: RegExpExecArray | null;
				let foundAt = -1;
				let foundLen = 0;
				while ((match = cand.regex.exec(seg.text)) !== null) {
					const start = match.index;
					const end = start + match[0].length;
					const before = start > 0 ? seg.text[start - 1] : undefined;
					const after = end < seg.text.length ? seg.text[end] : undefined;
					if (!isWordChar(before) && !isWordChar(after)) {
						foundAt = start;
						foundLen = match[0].length;
						break;
					}
				}

				if (foundAt === -1) {
					nextSegments.push(seg);
					continue;
				}

				const prefix = seg.text.slice(0, foundAt);
				const matchedText = seg.text.slice(foundAt, foundAt + foundLen);
				const suffix = seg.text.slice(foundAt + foundLen);

				if (prefix) nextSegments.push({ text: prefix, locked: false });
				const anchor = `<a href="/glossar/${encodeURIComponent(cand.slug)}" class="glossary-autolink"${cand.attributes}>${matchedText}</a>`;
				nextSegments.push({ text: anchor, locked: true });
				if (suffix) nextSegments.push({ text: suffix, locked: false });

				linkedSlugs.add(cand.slug);
				matchedThisSlug = true;
			}

			segments = nextSegments;
		}

		output.push(segments.map((s) => s.text).join(''));
	}

	return output.join('');
}
