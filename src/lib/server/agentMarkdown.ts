import type { Post } from './db';
import { formatIssueNumber } from '#lib/slug';
import { expandEmbedsInMarkdown } from './embeds';
import {
	CONTENT_TYPES,
	SECTION_CONFIGS,
	contentUrlForItem,
	defaultLicenseForType,
	markdownUrlForItem,
	normalizeContentType,
	type ContentType
} from '#lib/contentModel';

export function getPublicSiteUrl(): string {
	return (process.env.PUBLIC_SITE_URL || process.env.ORIGIN || 'https://nyxta.dev').replace(/\/+$/, '');
}

function yamlEscape(value: string): string {
	return JSON.stringify(value);
}

function yamlStringArray(values: string[]): string {
	return `[${values.map((v) => yamlEscape(v)).join(', ')}]`;
}

export interface MarkdownExportOptions {
	folderPath?: string | null;
	includeStatus?: boolean;
	includeOldSlugs?: boolean;
	embedTargets?: readonly Post[];
	allowDraftEmbeds?: boolean;
}

export function formatPostAsMarkdown(
	post: Post,
	siteUrl = getPublicSiteUrl(),
	options: MarkdownExportOptions = {}
): string {
	const type = normalizeContentType(post.type);
	const canonical = `${siteUrl}${contentUrlForItem({ type, slug: post.slug })}`;
	const markdownUrl = `${siteUrl}${markdownUrlForItem({ type, slug: post.slug })}`;
	const license = (post.license || '').trim() || defaultLicenseForType(type);

	const lines = [
		'---',
		`title: ${yamlEscape(post.title)}`,
		`type: ${yamlEscape(type)}`,
		`issue: ${yamlEscape(formatIssueNumber(post.issue_number))}`,
		`topic: ${yamlEscape(post.topic)}`
	];
	if (Array.isArray(post.tags) && post.tags.length > 0) {
		lines.push(`tags: ${yamlStringArray(post.tags)}`);
	}
	if (options.includeStatus) {
		lines.push(`status: ${yamlEscape(post.status)}`);
	}
	if (options.includeOldSlugs && post.old_slugs?.length) {
		lines.push(`old_slugs: ${yamlStringArray(post.old_slugs)}`);
	}
	if (options.folderPath) {
		lines.push(`folder: ${yamlEscape(options.folderPath)}`);
	}
	lines.push(
		`author: ${yamlEscape(post.author_name)}`,
		`slug: ${yamlEscape(post.slug)}`,
		`url: ${yamlEscape(canonical)}`,
		`markdown_url: ${yamlEscape(markdownUrl)}`,
		`published_at: ${yamlEscape(post.published_at || post.updated_at)}`,
		`updated_at: ${yamlEscape(post.updated_at)}`
	);
	if (post.reviewed_at) {
		lines.push(`reviewed_at: ${yamlEscape(post.reviewed_at)}`);
	}
	if (post.review_interval) {
		lines.push(`review_interval: ${yamlEscape(post.review_interval)}`);
	}
	lines.push(`license: ${yamlEscape(license)}`);

	if (post.ai_assist) {
		lines.push(`ai_assist: ${yamlEscape(post.ai_assist)}`);
	}
	if (Array.isArray(post.related) && post.related.length > 0) {
		lines.push(`related: ${yamlStringArray(post.related)}`);
	}
	if (Array.isArray(post.sources) && post.sources.length > 0) {
		lines.push(`sources: ${yamlStringArray(post.sources)}`);
	}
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

	// Type-specific fields
	const meta = post.meta ?? {};
	if (meta.short) lines.push(`short: ${yamlEscape(meta.short)}`);
	if (meta.aliases && meta.aliases.length > 0) lines.push(`aliases: ${yamlStringArray(meta.aliases)}`);
	if (meta.en_term) lines.push(`en_term: ${yamlEscape(meta.en_term)}`);
	if (meta.data_sources && meta.data_sources.length > 0) {
		lines.push(`data_sources: ${yamlStringArray(meta.data_sources)}`);
	}
	if (meta.mitre_attack && meta.mitre_attack.length > 0) {
		lines.push(`mitre_attack: ${yamlStringArray(meta.mitre_attack)}`);
	}
	if (meta.severity) lines.push(`severity: ${yamlEscape(meta.severity)}`);
	if (meta.maturity) lines.push(`maturity: ${yamlEscape(meta.maturity)}`);
	if (meta.false_positives && meta.false_positives.length > 0) {
		lines.push(`false_positives: ${yamlStringArray(meta.false_positives)}`);
	}
	if (meta.format) lines.push(`format: ${yamlEscape(meta.format)}`);
	if (meta.rule_file) lines.push(`rule_file: ${yamlEscape(meta.rule_file)}`);
	if (meta.tested_with && meta.tested_with.length > 0) {
		lines.push(`tested_with: ${yamlStringArray(meta.tested_with)}`);
	}
	if (meta.download) lines.push(`download: ${yamlEscape(meta.download)}`);
	if (meta.audience) lines.push(`audience: ${yamlEscape(meta.audience)}`);
	if (meta.steps && meta.steps.length > 0) lines.push(`steps: ${yamlStringArray(meta.steps)}`);
	if (meta.estimated_time) lines.push(`estimated_time: ${yamlEscape(meta.estimated_time)}`);

	lines.push('---', '', `# ${post.title}`, '');
	if (post.excerpt) {
		lines.push(`> ${post.excerpt}`, '');
	}
	const bodyText = options.embedTargets
		? expandEmbedsInMarkdown(post.body_md.trim(), options.embedTargets, siteUrl, {
				allowDrafts: options.allowDraftEmbeds,
				currentSlug: post.slug
			})
		: post.body_md.trim();
	lines.push(bodyText, '');
	return lines.join('\n');
}

export interface LlmsIndexOptions {
	sectionType?: ContentType;
	visibleTypes?: ContentType[];
}

export function formatLlmsIndex(
	posts: Post[],
	siteUrl = getPublicSiteUrl(),
	options: LlmsIndexOptions = {}
): string {
	const activeTypes = options.visibleTypes ?? CONTENT_TYPES;
	const typesToRender = options.sectionType
		? activeTypes.filter((type) => type === options.sectionType)
		: activeTypes;
	const filtered = posts.filter((post) => post.status === 'published' && typesToRender.includes(normalizeContentType(post.type)));
	const labels = typesToRender.map((type) => SECTION_CONFIGS[type].label);
	const overview = labels.length
		? ` Hier findest du ${new Intl.ListFormat('de').format(labels)}.`
		: '';
	const heading = options.sectionType && labels.length ? `# nyxta.dev — ${labels[0]}` : '# nyxta.dev';

	const lines = [
		heading,
		'',
		`> Wissenssammlung von Cedric und Tom zur IT-Sicherheit.${overview} Die Inhalte sind unter ihrer jeweiligen \`.md\`-Adresse oder per \`Accept: text/markdown\` abrufbar.`,
		'',
		'## Endpunkte für Agenten',
		'',
		`- [Vollständige Markdown-Ausgabe aller Inhalte](${siteUrl}/llms-full.txt)`,
		`- [RSS-2.0-Feed](${siteUrl}/rss.xml)`,
		`- [XML-Sitemap](${siteUrl}/sitemap.xml)`,
		`- [Suche & Filter](${siteUrl}/suche)`,
		`- [Quellcode des Blog-CMS](https://github.com/Nyxta-dev/nyxta-blog)`,
		''
	];

	if (!options.sectionType) {
		lines.push('## Bereiche', '');
		for (const t of activeTypes) {
			const cfg = SECTION_CONFIGS[t];
			const count = filtered.filter((p) => normalizeContentType(p.type) === t).length;
			lines.push(`- [${cfg.label}](${siteUrl}${cfg.path}) (${count}) — ${cfg.description}`);
		}
		lines.push('');
	}

	for (const t of typesToRender) {
		const cfg = SECTION_CONFIGS[t];
		const group = filtered.filter((p) => normalizeContentType(p.type) === t);
		if (group.length === 0 && !options.sectionType) continue;

		lines.push(`## ${cfg.label}`, '');
		if (group.length === 0) {
			lines.push('_Noch keine veröffentlichten Inhalte in diesem Bereich._', '');
			continue;
		}

		for (const post of group) {
			const date = (post.published_at || post.updated_at).slice(0, 10);
			const summaryText = post.excerpt || post.meta?.short || '';
			const summary = summaryText ? `: ${summaryText}` : '';
			const tagSuffix =
				Array.isArray(post.tags) && post.tags.length > 0 ? ` · ${post.tags.join(', ')}` : '';
			const license = (post.license || '').trim() || defaultLicenseForType(t);
			const mdUrl = `${siteUrl}${markdownUrlForItem({ type: t, slug: post.slug })}`;
			const prefix = t === 'beitrag' ? `${formatIssueNumber(post.issue_number)} ` : '';
			lines.push(
				`- [${prefix}${post.title}](${mdUrl}) (${post.topic}${tagSuffix}, ${date}, Lizenz: ${license})${summary}`
			);
		}
		lines.push('');
	}

	return lines.join('\n');
}

export function formatLlmsFull(
	posts: Post[],
	siteUrl = getPublicSiteUrl(),
	resolveFolderPath?: (folderId: number | null) => string | null
): string {
	const published = posts.filter((p) => p.status === 'published');
	const header = [
		'# nyxta.dev — Vollständige Markdown-Ausgabe',
		'',
		`Quelle: ${siteUrl}`,
		`Inhalte: ${published.length}`,
		'',
		'---',
		''
	].join('\n');

	const bodies = published
		.map((p) =>
			formatPostAsMarkdown(p, siteUrl, {
				folderPath: resolveFolderPath ? resolveFolderPath(p.folder_id) : null,
				embedTargets: published
			})
		)
		.join('\n---\n\n');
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
