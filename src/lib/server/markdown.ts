import { Marked, type RendererObject, type Tokens } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { slugify } from '#lib/slug';
import { highlightCode } from './highlight';
import type { Post } from './db';
import { parseEmbedDirective, renderEmbedCardHtml, resolveEmbedTarget } from './embeds';

export interface ArticleHeading {
	id: string;
	text: string;
	depth: 2 | 3 | 4;
}

export interface RenderMarkdownOptions {
	drawingUploadUrls?: ReadonlySet<string>;
	embedTargets?: readonly Post[];
	allowDraftEmbeds?: boolean;
	currentSlug?: string;
	embedDepth?: number;
}

export const AGENT_COPY_LABEL = 'Anweisungen für meinen Agent kopieren';

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function agentSourceLabel(rawUrl: string): string {
	try {
		const parsed = new URL(rawUrl);
		const segments = parsed.pathname.split('/').filter(Boolean);
		const last = segments.at(-1);
		return last || parsed.hostname || 'Quelle';
	} catch {
		return 'Quelle';
	}
}

function createMarkdownParser(options: RenderMarkdownOptions = {}) {
	const headings: ArticleHeading[] = [];
	const usedIds = new Map<string, number>();
	const drawingUploadUrls = options.drawingUploadUrls;
	const embedDepth = options.embedDepth ?? 0;
	const embedTargets = options.embedTargets;
	const allowDraftEmbeds = options.allowDraftEmbeds ?? false;
	const currentSlug = options.currentSlug;

	const renderer: RendererObject = {
		paragraph(token: Tokens.Paragraph): string {
			if (embedDepth === 0 && embedTargets) {
				const ref = parseEmbedDirective(token.raw);
				if (ref) {
					const target = resolveEmbedTarget(ref, embedTargets, {
						allowDrafts: allowDraftEmbeds,
						currentSlug
					});
					return renderEmbedCardHtml(ref, target, {
						allowDrafts: allowDraftEmbeds,
						renderNestedMarkdown: (nestedMd) =>
							renderMarkdown(nestedMd, {
								drawingUploadUrls,
								embedDepth: embedDepth + 1
							})
					});
				}
			}
			return `<p>${this.parser.parseInline(token.tokens)}</p>\n`;
		},
		heading({ tokens, depth }: Tokens.Heading): string {
			const html = this.parser.parseInline(tokens);
			const plain = html.replace(/<[^>]+>/g, '').trim();
			if (embedDepth > 0) {
				return `<h4 class="embed-card-heading">${html}</h4>\n`;
			}
			const baseId = slugify(plain) || 'abschnitt';
			const count = usedIds.get(baseId) ?? 0;
			usedIds.set(baseId, count + 1);
			const id = count === 0 ? baseId : `${baseId}-${count + 1}`;
			const level = Math.min(Math.max(depth, 2), 4) as 2 | 3 | 4;
			if (plain) {
				headings.push({ id, text: plain, depth: level });
			}
			const anchor = `<a class="heading-anchor" href="#${id}" aria-label="Link zu Abschnitt: ${escapeHtml(plain)}">#</a>`;
			return `<h${level} id="${id}">${html}${anchor}</h${level}>\n`;
		},
		code({ text, lang }: Tokens.Code): string {
			const rawLang = (lang || '').trim();
			// Support optional "lang:label" syntax e.g. ```haproxy:/etc/haproxy/haproxy.cfg
			const colonIdx = rawLang.indexOf(':');
			const [language, filename] =
				colonIdx !== -1
					? [rawLang.slice(0, colonIdx).trim(), rawLang.slice(colonIdx + 1).trim()]
					: [rawLang, ''];
			const normalizedLang = language.toLowerCase();
			if (normalizedLang === 'agent' || normalizedLang === 'agent-prompt') {
				const isUrl = /^https?:\/\//i.test(filename);
				const labelText = isUrl || !filename ? 'Für KI-Agenten' : filename;
				const sourceLink = isUrl
					? `<a class="agent-source-link" href="${escapeHtml(filename)}" target="_blank" rel="noopener noreferrer">${escapeHtml(agentSourceLabel(filename))}</a>`
					: '';
				return (
					`<div class="code-frame code-frame--agent">` +
					`<div class="code-frame-head">` +
					`<span class="code-frame-label">${escapeHtml(labelText)}${sourceLink ? ` · ${sourceLink}` : ''}</span>` +
					`<span class="code-frame-right">` +
					`<button type="button" class="code-copy-btn code-copy-btn--agent" data-copy-code data-copy-label="${AGENT_COPY_LABEL}">${AGENT_COPY_LABEL}</button>` +
					`</span>` +
					`</div>` +
					`<pre class="agent-prompt-body"><code>${escapeHtml(text)}</code></pre>` +
					`</div>\n`
				);
			}
			const headerLeft = filename || language || 'Code';
			const headerRight = filename && language ? language : '';
			const highlighted = highlightCode(text, language);
			return (
				`<div class="code-frame">` +
				`<div class="code-frame-head">` +
				`<span class="code-frame-label">${escapeHtml(headerLeft)}</span>` +
				`<span class="code-frame-right">` +
				(headerRight ? `<span class="code-frame-lang">${escapeHtml(headerRight)}</span>` : '') +
				`<button type="button" class="code-copy-btn" data-copy-code aria-label="Codeblock ${escapeHtml(headerLeft)} kopieren">Kopieren</button>` +
				`</span>` +
				`</div>` +
				`<pre><code>${highlighted}</code></pre>` +
				`</div>\n`
			);
		},
		table(token: Tokens.Table): string {
			const headerCells = token.header
				.map((cell, idx) => {
					const align = token.align[idx];
					const alignAttr = align ? ` align="${align}"` : '';
					return `<th${alignAttr}>${this.parser.parseInline(cell.tokens)}</th>`;
				})
				.join('');
			const bodyRows = token.rows
				.map((row) => {
					const cells = row
						.map((cell, idx) => {
							const align = token.align[idx];
							const alignAttr = align ? ` align="${align}"` : '';
							return `<td${alignAttr}>${this.parser.parseInline(cell.tokens)}</td>`;
						})
						.join('');
					return `<tr>${cells}</tr>`;
				})
				.join('');
			return (
				`<div class="table-wrap" tabindex="0" role="region" aria-label="Tabelle">` +
				`<table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table>` +
				`</div>\n`
			);
		},
		link({ href, title, tokens }: Tokens.Link): string {
			const text = this.parser.parseInline(tokens);
			const safeHref = href || '#';
			const isExternal = /^https?:\/\//i.test(safeHref);
			const rawTitle = (title || '').trim();
			const isSponsored = /^(?:werbung|affiliate|anzeige|sponsored)\b/i.test(rawTitle);
			const cleanTitle = rawTitle.replace(/^(?:werbung|affiliate|anzeige|sponsored)\s*[:–-]?\s*/i, '').trim();
			const titleAttr = cleanTitle
				? ` title="${escapeHtml(cleanTitle)}"`
				: isSponsored
					? ' title="Partnerlink (Werbung)"'
					: '';
			const relValue = isExternal
				? isSponsored
					? 'noopener noreferrer sponsored'
					: 'noopener noreferrer'
				: isSponsored
					? 'sponsored'
					: '';
			const relAttr = isExternal
				? ` target="_blank" rel="${relValue}"`
				: relValue
					? ` rel="${relValue}"`
					: '';
			const adBadge = isSponsored
				? ' <span class="ad-label" aria-label="Werbung">Werbung</span>'
				: '';
			return `<a href="${escapeHtml(safeHref)}"${titleAttr}${relAttr}>${text}</a>${adBadge}`;
		},
		image({ href, title, text }: Tokens.Image): string {
			const safeHref = href || '';
			const alt = escapeHtml(text || '');
			const caption = title ? `<figcaption>${escapeHtml(title)}</figcaption>` : '';
			const isDrawing = Boolean(drawingUploadUrls && drawingUploadUrls.has(safeHref));
			if (isDrawing) {
				return `<figure class="prose-figure prose-figure--drawing"><div class="drawing-frame"><img src="${escapeHtml(safeHref)}" alt="${alt}" loading="lazy" decoding="async" /></div>${caption}</figure>`;
			}
			return `<figure class="prose-figure"><img src="${escapeHtml(safeHref)}" alt="${alt}" loading="lazy" decoding="async" />${caption}</figure>`;
		}
	};

	const instance = new Marked({
		gfm: true,
		breaks: false
	});
	instance.use({ renderer });
	return { instance, headings };
}

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
	allowedTags: [
		'h2',
		'h3',
		'h4',
		'p',
		'br',
		'hr',
		'strong',
		'em',
		'del',
		'code',
		'pre',
		'blockquote',
		'ul',
		'ol',
		'li',
		'input',
		'a',
		'img',
		'figure',
		'figcaption',
		'table',
		'thead',
		'tbody',
		'tr',
		'th',
		'td',
		'div',
		'span',
		'button',
		'aside',
		'details',
		'summary',
		'dl',
		'dt',
		'dd'
	],
	allowedAttributes: {
		h2: ['id'],
		h3: ['id'],
		h4: ['id', 'class'],
		p: ['class'],
		a: [
			'href',
			'title',
			'target',
			'rel',
			'class',
			'aria-label',
			'data-glossary-term',
			'data-glossary-en',
			'data-glossary-short'
		],
		img: ['src', 'alt', 'loading', 'decoding'],
		input: ['type', 'checked', 'disabled', 'aria-label'],
		figure: ['class'],
		pre: ['class'],
		div: ['class', 'tabindex', 'role', 'aria-label'],
		span: ['class', 'aria-label'],
		button: ['type', 'class', 'data-copy-code', 'data-copy-label', 'aria-label'],
		aside: ['class', 'aria-label'],
		details: ['class'],
		summary: ['class'],
		dl: ['class'],
		dt: ['class'],
		dd: ['class'],
		th: ['align'],
		td: ['align']
	},
	allowedClasses: {
		h4: ['embed-card-heading'],
		p: ['embed-card-excerpt'],
		a: [
			'heading-anchor',
			'glossary-autolink',
			'agent-source-link',
			'embed-card-link',
			'embed-card-inline-link',
			'label-chip',
			'label-chip--accent'
		],
		aside: ['embed-card', 'embed-card--use-case', 'embed-card--regel', 'embed-card--missing'],
		details: ['embed-card-details'],
		summary: ['embed-card-summary'],
		dl: ['embed-card-meta'],
		div: [
			'code-frame',
			'code-frame--agent',
			'code-frame-head',
			'table-wrap',
			'drawing-frame',
			'embed-card-head',
			'embed-card-title',
			'embed-card-meta-row',
			'embed-card-code',
			'embed-card-body'
		],
		pre: ['agent-prompt-body'],
		span: [
			'code-frame-label',
			'code-frame-right',
			'code-frame-lang',
			'hl-comment',
			'hl-keyword',
			'hl-string',
			'hl-number',
			'ad-label',
			'embed-card-badge-group',
			'embed-card-type',
			'embed-card-status',
			'embed-card-techniques',
			'embed-card-technique'
		],
		figure: ['prose-figure', 'prose-figure--drawing'],
		button: ['code-copy-btn', 'code-copy-btn--agent']
	},
	transformTags: {
		input: (_tagName, attribs) => {
			if ((attribs.type || '').toLowerCase() !== 'checkbox') {
				return { tagName: 'span', attribs: {} };
			}
			const isChecked = 'checked' in attribs;
			const nextAttribs: Record<string, string> = {
				type: 'checkbox',
				disabled: '',
				'aria-label': isChecked ? 'Erledigt' : 'Offen'
			};
			if (isChecked) {
				nextAttribs.checked = '';
			}
			return { tagName: 'input', attribs: nextAttribs };
		}
	},
	allowedSchemes: ['http', 'https', 'mailto'],
	allowedSchemesByTag: {
		img: ['http', 'https']
	},
	allowProtocolRelative: false
};

export function sanitizeRenderedHtml(html: string): string {
	return sanitizeHtml(html, SANITIZE_OPTIONS);
}

export function renderMarkdownWithHeadings(
	markdown: string,
	options: RenderMarkdownOptions = {}
): {
	html: string;
	headings: ArticleHeading[];
} {
	const { instance, headings } = createMarkdownParser(options);
	const raw = instance.parse(markdown || '', { async: false }) as string;
	return {
		html: sanitizeRenderedHtml(raw),
		headings
	};
}

export function renderMarkdown(markdown: string, options: RenderMarkdownOptions = {}): string {
	return renderMarkdownWithHeadings(markdown, options).html;
}

export function estimateReadingMinutes(markdown: string): number {
	const plain = (markdown || '')
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/`[^`]*`/g, ' ')
		.replace(/[#>*_[\]()-]/g, ' ');
	const words = plain.trim().split(/\s+/).filter(Boolean).length;
	return Math.max(1, Math.round(words / 210));
}
