import type { Post } from './db';
import { formatIssueNumber } from '#lib/slug';

export function getPublicSiteUrl(): string {
	return (process.env.PUBLIC_SITE_URL || process.env.ORIGIN || 'https://nyxta.dev').replace(/\/+$/, '');
}

function yamlEscape(value: string): string {
	return JSON.stringify(value);
}

export interface MarkdownExportOptions {
	folderPath?: string | null;
	includeStatus?: boolean;
}

export function formatPostAsMarkdown(
	post: Post,
	siteUrl = getPublicSiteUrl(),
	options: MarkdownExportOptions = {}
): string {
	const canonical = `${siteUrl}/posts/${post.slug}`;
	const lines = [
		'---',
		`title: ${yamlEscape(post.title)}`,
		`issue: ${yamlEscape(formatIssueNumber(post.issue_number))}`,
		`topic: ${yamlEscape(post.topic)}`
	];
	if (Array.isArray(post.tags) && post.tags.length > 0) {
		lines.push(`tags: [${post.tags.map((t) => yamlEscape(t)).join(', ')}]`);
	}
	if (options.includeStatus) {
		lines.push(`status: ${yamlEscape(post.status)}`);
	}
	if (options.folderPath) {
		lines.push(`folder: ${yamlEscape(options.folderPath)}`);
	}
	lines.push(
		`author: ${yamlEscape(post.author_name)}`,
		`slug: ${yamlEscape(post.slug)}`,
		`url: ${yamlEscape(canonical)}`,
		`markdown_url: ${yamlEscape(`${canonical}.md`)}`,
		`published_at: ${yamlEscape(post.published_at || post.updated_at)}`,
		`updated_at: ${yamlEscape(post.updated_at)}`
	);
	if (post.excerpt) {
		lines.push(`excerpt: ${yamlEscape(post.excerpt)}`);
	}
	if (post.cover_image) {
		const imgUrl = post.cover_image.startsWith('http')
			? post.cover_image
			: `${siteUrl}${post.cover_image}`;
		lines.push(`cover_image: ${yamlEscape(imgUrl)}`);
	}
	if (post.cover_caption) {
		lines.push(`cover_caption: ${yamlEscape(post.cover_caption)}`);
	}
	lines.push('---', '', `# ${post.title}`, '');
	if (post.excerpt) {
		lines.push(`> ${post.excerpt}`, '');
	}
	lines.push(post.body_md.trim(), '');
	return lines.join('\n');
}

export function formatLlmsIndex(posts: Post[], siteUrl = getPublicSiteUrl()): string {
	const lines = [
		'# nyxta.dev',
		'',
		'> Wissenssammlung für Security-Spezialisten von Cedric und Tom: SIEM, SOC, Erkennungsregeln, Ingest-Pipelines, Use Cases und Sicherheitsprozesse. Jeder Beitrag steht direkt als reines Markdown unter `/posts/<slug>.md` oder per `Accept: text/markdown` bereit.',
		'',
		'## Endpunkte für Agenten',
		'',
		`- [Vollständige Markdown-Ausgabe aller Beiträge](${siteUrl}/llms-full.txt)`,
		`- [RSS-2.0-Feed](${siteUrl}/rss.xml)`,
		`- [XML-Sitemap](${siteUrl}/sitemap.xml)`,
		`- [Quellcode des Blog-CMS](https://github.com/Nyxta-dev/nyxta-blog)`,
		'',
		'## Veröffentlichte Beiträge',
		''
	];

	for (const post of posts) {
		const date = (post.published_at || post.updated_at).slice(0, 10);
		const summary = post.excerpt ? `: ${post.excerpt}` : '';
		const tagSuffix =
			Array.isArray(post.tags) && post.tags.length > 0 ? ` · ${post.tags.join(', ')}` : '';
		lines.push(
			`- [${formatIssueNumber(post.issue_number)} ${post.title}](${siteUrl}/posts/${post.slug}.md) (${post.topic}${tagSuffix}, ${date})${summary}`
		);
	}
	lines.push('');
	return lines.join('\n');
}

export function formatLlmsFull(posts: Post[], siteUrl = getPublicSiteUrl()): string {
	const header = [
		'# nyxta.dev — Vollständige Markdown-Ausgabe',
		'',
		`Quelle: ${siteUrl}`,
		`Beiträge: ${posts.length}`,
		'',
		'---',
		''
	].join('\n');

	const bodies = posts.map((p) => formatPostAsMarkdown(p, siteUrl)).join('\n---\n\n');
	return header + bodies;
}

/**
 * Returns true when an HTTP client explicitly prefers Markdown over HTML
 * (e.g. `Accept: text/markdown` or `Accept: text/markdown, text/html;q=0.8`).
 */
export function prefersMarkdown(acceptHeader: string | null): boolean {
	if (!acceptHeader) return false;
	const parts = acceptHeader
		.split(',')
		.map((part) => {
			const [rawType, ...params] = part.trim().split(';');
			const type = rawType.trim().toLowerCase();
			let q = 1;
			for (const p of params) {
				const [k, v] = p.trim().split('=');
				if (k?.toLowerCase() === 'q' && v) {
					const parsed = Number.parseFloat(v);
					if (Number.isFinite(parsed)) q = parsed;
				}
			}
			return { type, q };
		})
		.filter((p) => p.type.length > 0 && p.q > 0);

	const mdEntry = parts.find((p) => p.type === 'text/markdown' || p.type === 'text/x-markdown');
	if (!mdEntry) return false;
	const htmlEntry = parts.find((p) => p.type === 'text/html' || p.type === 'application/xhtml+xml');
	if (!htmlEntry) return true;
	return mdEntry.q >= htmlEntry.q;
}

export function markdownResponse(body: string, extraHeaders: Record<string, string> = {}): Response {
	return new Response(body, {
		status: 200,
		headers: {
			'Content-Type': 'text/markdown; charset=utf-8',
			'Cache-Control': 'public, max-age=120',
			'X-Content-Type-Options': 'nosniff',
			...extraHeaders
		}
	});
}
