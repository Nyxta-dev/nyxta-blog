import { Marked } from 'marked';
import type { Post } from './db';
import {
	SECTION_CONFIGS,
	contentUrlForItem,
	markdownUrlForItem,
	mitreAttackUrl,
	normalizeContentType,
	statusLabel
} from '#lib/contentModel';
import { slugify } from '#lib/slug';

export type EmbeddableType = 'use-case' | 'regel';

export interface EmbedRef {
	type: EmbeddableType;
	slug: string;
	raw: string;
}

const EMBED_LINE_RE = /^::embed\[\s*\/?(use-cases?|regeln?)\/([a-z0-9][a-z0-9-]*)\s*\]$/i;
const FENCE_RE = /^(\s*)(`{3,}|~{3,})/;
const EMBED_LEXER = new Marked({ gfm: true, breaks: false });

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function normalizeEmbedType(rawType: string): EmbeddableType | null {
	const lower = rawType.trim().toLowerCase();
	if (lower === 'use-case' || lower === 'use-cases') return 'use-case';
	if (lower === 'regel' || lower === 'regeln') return 'regel';
	return null;
}

/**
 * Parses a standalone `::embed[use-case/<slug>]` or `::embed[regel/<slug>]` directive.
 * Plural section segments (`use-cases/`, `regeln/`) and an optional leading `/` are accepted too.
 */
export function parseEmbedDirective(rawText: string): EmbedRef | null {
	const trimmed = rawText.trim();
	const match = EMBED_LINE_RE.exec(trimmed);
	if (!match) return null;
	const type = normalizeEmbedType(match[1]);
	const slug = slugify(match[2]);
	if (!type || !slug) return null;
	return { type, slug, raw: trimmed };
}

/**
 * Extracts all standalone top-level embed directives from Markdown using the same
 * Marked block tokenizer as HTML rendering (ignoring fenced/indented code blocks
 * and directives attached to adjacent paragraph lines without a blank line).
 */
export function extractEmbedRefs(markdown: string): EmbedRef[] {
	if (!markdown) return [];
	const refs: EmbedRef[] = [];
	const tokens = EMBED_LEXER.lexer(markdown);
	for (const token of tokens) {
		if (token.type !== 'paragraph') continue;
		const ref = parseEmbedDirective(token.raw);
		if (ref) refs.push(ref);
	}
	return refs;
}

/**
 * Resolves an embed reference against available posts (matching current slug or old_slugs).
 * Current slugs always take precedence over old slugs. Unpublished targets require `allowDrafts`.
 */
export function resolveEmbedTarget(
	ref: EmbedRef,
	targets: readonly Post[],
	options: { allowDrafts?: boolean; currentSlug?: string } = {}
): Post | null {
	const eligible = targets.filter(
		(p) =>
			normalizeContentType(p.type) === ref.type &&
			(options.allowDrafts || p.status === 'published')
	);
	const exact = eligible.find((p) => p.slug === ref.slug);
	const match = exact ?? eligible.find((p) => p.old_slugs?.includes(ref.slug)) ?? null;
	if (!match) return null;
	if (options.currentSlug && match.slug === options.currentSlug) return null;
	return match;
}

/**
 * Splits out the first fenced code block from a `regel` Markdown body so the rule snippet
 * can be rendered directly visible while prose notes collapse into `<details>`.
 */
export function extractLeadingCodeBlock(markdown: string): {
	codeBlockMarkdown: string | null;
	restMarkdown: string;
} {
	if (!markdown) return { codeBlockMarkdown: null, restMarkdown: '' };
	const lines = markdown.split(/\r?\n/);
	let start = -1;
	let end = -1;
	let fenceChar = '';
	let fenceLen = 0;

	for (let i = 0; i < lines.length; i++) {
		const m = FENCE_RE.exec(lines[i]);
		if (!m) continue;
		const marker = m[2];
		if (start === -1) {
			start = i;
			fenceChar = marker[0];
			fenceLen = marker.length;
		} else if (marker[0] === fenceChar && marker.length >= fenceLen && lines[i].trim() === marker) {
			end = i;
			break;
		}
	}

	if (start === -1 || end === -1) {
		return { codeBlockMarkdown: null, restMarkdown: markdown.trim() };
	}

	const codeBlockMarkdown = lines.slice(start, end + 1).join('\n');
	const before = lines.slice(0, start);
	const after = lines.slice(end + 1);
	const restMarkdown = [...before, '', ...after].join('\n').replace(/\n{3,}/g, '\n\n').trim();
	return { codeBlockMarkdown, restMarkdown };
}

export interface RenderEmbedCardOptions {
	allowDrafts?: boolean;
	renderNestedMarkdown: (markdown: string) => string;
}

function buildMetaRows(target: Post): string {
	const type = normalizeContentType(target.type);
	const meta = target.meta ?? {};
	const rows: string[] = [];

	const addRow = (label: string, valueHtml: string) => {
		rows.push(`<div class="embed-card-meta-row"><dt>${escapeHtml(label)}</dt><dd>${valueHtml}</dd></div>`);
	};

	if (type === 'use-case') {
		if (meta.severity) addRow('Schweregrad', escapeHtml(meta.severity));
		if (meta.maturity) addRow('Reifegrad', escapeHtml(meta.maturity));
		if (meta.data_sources?.length) addRow('Datenquellen', escapeHtml(meta.data_sources.join(', ')));
		if (meta.false_positives?.length) {
			addRow('Fehlalarme', escapeHtml(meta.false_positives.join(' · ')));
		}
	} else if (type === 'regel') {
		if (meta.format) addRow('Regelformat', escapeHtml(meta.format));
		if (meta.tested_with?.length) addRow('Getestet mit', escapeHtml(meta.tested_with.join(', ')));
		if (meta.rule_file) {
			const safeHref = /^(\/?(rules|downloads)\/|https:\/\/)/.test(meta.rule_file)
				? meta.rule_file.replace(/^(?=rules\/|downloads\/)/, '/')
				: '';
			if (safeHref) {
				const isExternal = /^https:\/\//i.test(safeHref);
				const rel = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
				addRow('Regeldatei', `<a class="embed-card-inline-link" href="${escapeHtml(safeHref)}"${rel}>${escapeHtml(meta.rule_file)}</a>`);
			} else {
				addRow('Regeldatei', escapeHtml(meta.rule_file));
			}
		}
	}

	if (meta.mitre_attack?.length) {
		const chips = meta.mitre_attack
			.map((tech) => {
				const encoded = encodeURIComponent(tech);
				return (
					`<span class="embed-card-technique">` +
					`<a href="/suche?mitre=${encoded}" class="label-chip label-chip--accent">${escapeHtml(tech)}</a>` +
					`<a class="embed-card-inline-link" href="${escapeHtml(mitreAttackUrl(tech))}" target="_blank" rel="noopener noreferrer">ATT&amp;CK</a>` +
					`</span>`
				);
			})
			.join('');
		addRow('MITRE ATT&CK', `<span class="embed-card-techniques">${chips}</span>`);
	}

	return rows.length > 0 ? `<dl class="embed-card-meta">${rows.join('')}</dl>` : '';
}

export function renderEmbedCardHtml(
	ref: EmbedRef,
	target: Post | null,
	options: RenderEmbedCardOptions
): string {
	if (!target) {
		if (!options.allowDrafts) return '';
		const sectionLabel = SECTION_CONFIGS[ref.type].singular;
		return (
			`<aside class="embed-card embed-card--missing" aria-label="Fehlende Einbettung">` +
			`<div class="embed-card-head">` +
			`<span class="embed-card-type">${escapeHtml(sectionLabel)}</span>` +
			`<span class="embed-card-status">Nicht gefunden</span>` +
			`</div>` +
			`<p class="embed-card-excerpt">Kein Eintrag für <code>${escapeHtml(ref.type)}/${escapeHtml(ref.slug)}</code> vorhanden.</p>` +
			`</aside>\n`
		);
	}

	const type = normalizeContentType(target.type) as EmbeddableType;
	const section = SECTION_CONFIGS[type];
	const url = contentUrlForItem(target);
	const draftBadge =
		target.status !== 'published'
			? ` <span class="embed-card-status">${escapeHtml(statusLabel(target.status))}</span>`
			: '';
	const excerptHtml = target.excerpt
		? `<p class="embed-card-excerpt">${escapeHtml(target.excerpt)}</p>`
		: '';
	const metaHtml = buildMetaRows(target);

	let contentHtml = '';
	if (type === 'regel') {
		const { codeBlockMarkdown, restMarkdown } = extractLeadingCodeBlock(target.body_md);
		const codeHtml = codeBlockMarkdown
			? `<div class="embed-card-code">${options.renderNestedMarkdown(codeBlockMarkdown)}</div>`
			: '';
		const detailsHtml = restMarkdown
			? `<details class="embed-card-details">` +
				`<summary class="embed-card-summary">Details &amp; Hinweise einblenden</summary>` +
				`<div class="embed-card-body">${options.renderNestedMarkdown(restMarkdown)}</div>` +
				`</details>`
			: '';
		contentHtml = codeHtml + detailsHtml;
	} else {
		const body = target.body_md.trim();
		if (body) {
			contentHtml =
				`<details class="embed-card-details">` +
				`<summary class="embed-card-summary">Vollständigen Steckbrief einblenden</summary>` +
				`<div class="embed-card-body">${options.renderNestedMarkdown(body)}</div>` +
				`</details>`;
		}
	}

	return (
		`<aside class="embed-card embed-card--${type}" aria-label="${escapeHtml(section.singular)}: ${escapeHtml(target.title)}">` +
		`<div class="embed-card-head">` +
		`<span class="embed-card-badge-group">` +
		`<span class="embed-card-type">${escapeHtml(section.singular)}</span>` +
		draftBadge +
		`</span>` +
		`<a class="embed-card-link" href="${escapeHtml(url)}">Vollständig öffnen</a>` +
		`</div>` +
		`<div class="embed-card-title"><a href="${escapeHtml(url)}">${escapeHtml(target.title)}</a></div>` +
		excerptHtml +
		metaHtml +
		contentHtml +
		`</aside>\n`
	);
}

/**
 * Expands standalone `::embed[...]` paragraphs in public Markdown exports (`.md` / `/llms-full.txt`)
 * into readable Markdown references pointing to the embedded entry's canonical `.md` URL.
 * Uses Marked's block lexer so expansion matches HTML rendering identically.
 * Never used for Git-Sync exports so source files keep the original directive untouched.
 */
export function expandEmbedsInMarkdown(
	markdown: string,
	targets: readonly Post[],
	siteUrl: string,
	options: { allowDrafts?: boolean; currentSlug?: string } = {}
): string {
	if (!markdown || targets.length === 0) return markdown;
	const base = siteUrl.replace(/\/+$/, '');
	const tokens = EMBED_LEXER.lexer(markdown);
	const out: string[] = [];

	for (const token of tokens) {
		if (token.type !== 'paragraph') {
			out.push(token.raw);
			continue;
		}
		const ref = parseEmbedDirective(token.raw);
		if (!ref) {
			out.push(token.raw);
			continue;
		}
		const target = resolveEmbedTarget(ref, targets, options);
		if (!target) {
			continue;
		}
		const trailing = token.raw.match(/\n*$/)?.[0] ?? '';
		const type = normalizeContentType(target.type) as EmbeddableType;
		const section = SECTION_CONFIGS[type];
		const mdUrl = `${base}${markdownUrlForItem(target)}`;
		const metaParts: string[] = [];
		if (target.meta?.severity) metaParts.push(`Schweregrad: ${target.meta.severity}`);
		if (target.meta?.format) metaParts.push(`Format: ${target.meta.format}`);
		if (target.meta?.mitre_attack?.length) {
			metaParts.push(`MITRE ATT&CK: ${target.meta.mitre_attack.join(', ')}`);
		}
		const blockLines = [`> **Eingebetteter ${section.singular}: [${target.title}](${mdUrl})**`];
		if (target.excerpt) blockLines.push(`> ${target.excerpt}`);
		if (metaParts.length > 0) blockLines.push(`> ${metaParts.join(' · ')}`);
		out.push(`${blockLines.join('\n')}${trailing}`);
	}
	return out.join('');
}
