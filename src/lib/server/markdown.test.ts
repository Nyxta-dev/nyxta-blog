import { describe, expect, it } from 'vitest';
import { estimateReadingMinutes, renderMarkdown, renderMarkdownWithHeadings } from './markdown';

describe('markdown renderer', () => {
	it('renders headings with anchors, highlighted code frames, and strips unsafe scripts', () => {
		const md = `## PROXY Protocol v2\n\n\`\`\`haproxy:/etc/haproxy/haproxy.cfg\nmode tcp\n\`\`\`\n\n<script>alert(1)</script>`;
		const { html, headings } = renderMarkdownWithHeadings(md);
		expect(headings).toEqual([{ id: 'proxy-protocol-v2', text: 'PROXY Protocol v2', depth: 2 }]);
		expect(html).toContain('<h2 id="proxy-protocol-v2">PROXY Protocol v2');
		expect(html).toContain('class="heading-anchor"');
		expect(html).toContain('/etc/haproxy/haproxy.cfg');
		expect(html).toContain('hl-keyword');
		expect(html).toContain('data-copy-code');
		expect(html).not.toContain('<script>');
	});

	it('deduplicates repeated heading IDs cleanly', () => {
		const { html, headings } = renderMarkdownWithHeadings('## Fazit\n\nText\n\n## Fazit\n');
		expect(headings.map((h) => h.id)).toEqual(['fazit', 'fazit-2']);
		expect(html).toContain('id="fazit"');
		expect(html).toContain('id="fazit-2"');
	});

	it('wraps Markdown tables in a scrollable accessible region', () => {
		const md = `| Profil | Verhalten |\n|---|---|\n| \`waf\` | 403 |`;
		const html = renderMarkdown(md);
		expect(html).toContain('<div class="table-wrap" tabindex="0" role="region" aria-label="Tabelle">');
		expect(html).toContain('<table>');
	});

	it('estimates reading time with minimum 1 minute', () => {
		expect(estimateReadingMinutes('Kurzer Satz.')).toBe(1);
		expect(estimateReadingMinutes('wort '.repeat(630))).toBe(3);
	});

	it('renders GFM task lists safely with labels while rejecting non-checkbox inputs', () => {
		const md = `- [x] WireGuard aktiv\n- [ ] DNS prüfen\n\n<input type="text" value="nope">`;
		const html = renderMarkdown(md);
		expect(html).toContain('type="checkbox"');
		expect(html).toContain('checked');
		expect(html).toContain('disabled');
		expect(html).toContain('aria-label="Erledigt"');
		expect(html).toContain('aria-label="Offen"');
		expect(html).not.toContain('type="text"');
	});

	it('frames Drawing Snapshots with prose-figure--drawing while keeping regular images standard', () => {
		const md = `![WAF Architektur](/uploads/draw123.svg "Abb. 1")\n\n![Foto](/uploads/photo.png)`;
		const html = renderMarkdown(md, {
			drawingUploadUrls: new Set(['/uploads/draw123.svg'])
		});
		expect(html).toContain('<figure class="prose-figure prose-figure--drawing">');
		expect(html).toContain('<div class="drawing-frame"><img src="/uploads/draw123.svg"');
		expect(html).toContain('<figcaption>Abb. 1</figcaption>');
		expect(html).toContain('<figure class="prose-figure"><img src="/uploads/photo.png"');
	});

	it('marks affiliate/advertising links with sponsored rel and visible Werbung badge', () => {
		const md = `Siehe [Hetzner Cloud](https://www.hetzner.com "Werbung: Partnerlink") und [Dokumentation](https://doc.crowdsec.net).`;
		const html = renderMarkdown(md);
		expect(html).toContain('rel="noopener noreferrer sponsored"');
		expect(html).toContain('<span class="ad-label" aria-label="Werbung">Werbung</span>');
		expect(html).toContain('href="https://doc.crowdsec.net" target="_blank" rel="noopener noreferrer"');
	});

	it('renders agent fenced blocks with a dedicated copy button and optional source link', () => {
		const md = [
			'```agent:https://github.com/Nyxta-dev/nyxta-use-case-lab/blob/main/AGENT.md',
			'Lies AGENT.md und setze das Lab auf.',
			'```'
		].join('\n');
		const html = renderMarkdown(md);
		expect(html).toContain('class="code-frame code-frame--agent"');
		expect(html).toContain('class="agent-source-link"');
		expect(html).toContain('href="https://github.com/Nyxta-dev/nyxta-use-case-lab/blob/main/AGENT.md"');
		expect(html).toContain('>AGENT.md</a>');
		expect(html).toContain('data-copy-label="Anweisungen für meinen Agent kopieren"');
		expect(html).toContain('Anweisungen für meinen Agent kopieren</button>');
		expect(html).toContain('<pre class="agent-prompt-body"><code>Lies AGENT.md und setze das Lab auf.</code></pre>');
	});

	it('handles agent edge cases, aliases, non-http URLs, and multi-colon code labels safely', () => {
		const bare = renderMarkdown('```agent\nStarte das Lab.\n```');
		expect(bare).toContain('Für KI-Agenten</span>');
		expect(bare).not.toContain('agent-source-link');

		const custom = renderMarkdown('```agent-prompt:Eigenes Label\nPrompt-Text\n```');
		expect(custom).toContain('Eigenes Label</span>');
		expect(custom).toContain('code-frame--agent');

		const otherFile = renderMarkdown('```agent:https://example.com/docs/setup.md\nAnweisung\n```');
		expect(otherFile).toContain('>setup.md</a>');
		expect(otherFile).not.toContain('>AGENT.md</a>');

		const unsafe = renderMarkdown('```agent:javascript:alert(1)\nAnweisung\n```');
		expect(unsafe).not.toContain('<a ');
		expect(unsafe).toContain('javascript:alert(1)</span>');

		const multiColon = renderMarkdown('```haproxy:/etc/foo:bar\nmode tcp\n```');
		expect(multiColon).toContain('/etc/foo:bar</span>');
	});
});
