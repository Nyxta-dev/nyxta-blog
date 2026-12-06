import { Marked, type RendererObject, type Tokens } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { slugify } from '#lib/slug';

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

const renderer: RendererObject = {
	heading({ tokens, depth }: Tokens.Heading): string {
		const html = this.parser.parseInline(tokens);
		const plain = html.replace(/<[^>]+>/g, '');
		const id = slugify(plain) || 'abschnitt';
		const level = Math.min(Math.max(depth, 2), 4);
		return `<h${level} id="${id}">${html}</h${level}>\n`;
	},
	code({ text, lang }: Tokens.Code): string {
		const rawLang = (lang || '').trim();
		// Support optional "lang:filename" syntax e.g. ```haproxy:/etc/haproxy/haproxy.cfg
		const [language, filename] = rawLang.includes(':')
			? rawLang.split(':', 2).map((s) => s.trim())
			: [rawLang, ''];
		const headerLeft = filename || language || 'Code';
		const headerRight = filename && language ? language : '';
		const safeCode = escapeHtml(text);
		return (
			`<div class="code-frame">` +
			`<div class="code-frame-head">` +
			`<span class="code-frame-label">${escapeHtml(headerLeft)}</span>` +
			`<span class="code-frame-right">` +
			(headerRight ? `<span class="code-frame-lang">${escapeHtml(headerRight)}</span>` : '') +
			`<button type="button" class="code-copy-btn" data-copy-code>Kopieren</button>` +
			`</span>` +
			`</div>` +
			`<pre><code>${safeCode}</code></pre>` +
			`</div>\n`
		);
	},
	link({ href, title, tokens }: Tokens.Link): string {
		const text = this.parser.parseInline(tokens);
		const safeHref = href || '#';
		const isExternal = /^https?:\/\//i.test(safeHref);
		const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
		const relAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
		return `<a href="${escapeHtml(safeHref)}"${titleAttr}${relAttr}>${text}</a>`;
	},
	image({ href, title, text }: Tokens.Image): string {
		const alt = escapeHtml(text || '');
		const caption = title ? `<figcaption>${escapeHtml(title)}</figcaption>` : '';
		return `<figure class="prose-figure"><img src="${escapeHtml(href || '')}" alt="${alt}" loading="lazy" />${caption}</figure>`;
	}
};

const markedInstance = new Marked({
	gfm: true,
	breaks: false
});
markedInstance.use({ renderer });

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
		'button'
	],
	allowedAttributes: {
		h2: ['id'],
		h3: ['id'],
		h4: ['id'],
		a: ['href', 'title', 'target', 'rel'],
		img: ['src', 'alt', 'loading'],
		input: ['type', 'checked', 'disabled'],
		figure: ['class'],
		div: ['class'],
		span: ['class'],
		button: ['type', 'class', 'data-copy-code'],
		th: ['align'],
		td: ['align']
	},
	transformTags: {
		input: (_tagName, attribs) => {
			if ((attribs.type || '').toLowerCase() !== 'checkbox') {
				return { tagName: 'span', attribs: {} };
			}
			const nextAttribs: Record<string, string> = {
				type: 'checkbox',
				disabled: ''
			};
			if ('checked' in attribs) {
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

export function renderMarkdown(markdown: string): string {
	const raw = markedInstance.parse(markdown || '', { async: false }) as string;
	return sanitizeHtml(raw, SANITIZE_OPTIONS);
}

export function estimateReadingMinutes(markdown: string): number {
	const plain = (markdown || '')
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/`[^`]*`/g, ' ')
		.replace(/[#>*_[\]()-]/g, ' ');
	const words = plain.trim().split(/\s+/).filter(Boolean).length;
	return Math.max(1, Math.round(words / 210));
}
