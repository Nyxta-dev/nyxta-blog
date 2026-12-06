import { describe, expect, it } from 'vitest';
import { estimateReadingMinutes, renderMarkdown } from './markdown';

describe('markdown renderer', () => {
	it('renders headings, code frames with filenames, and strips unsafe scripts', () => {
		const md = `## PROXY Protocol v2\n\n\`\`\`haproxy:/etc/haproxy/haproxy.cfg\nmode tcp\n\`\`\`\n\n<script>alert(1)</script>`;
		const html = renderMarkdown(md);
		expect(html).toContain('<h2 id="proxy-protocol-v2">PROXY Protocol v2</h2>');
		expect(html).toContain('/etc/haproxy/haproxy.cfg');
		expect(html).toContain('data-copy-code');
		expect(html).not.toContain('<script>');
	});

	it('estimates reading time with minimum 1 minute', () => {
		expect(estimateReadingMinutes('Kurzer Satz.')).toBe(1);
		expect(estimateReadingMinutes('wort '.repeat(630))).toBe(3);
	});

	it('renders GFM task lists safely while rejecting non-checkbox inputs', () => {
		const md = `- [x] WireGuard aktiv\n- [ ] DNS prüfen\n\n<input type="text" value="nope">`;
		const html = renderMarkdown(md);
		expect(html).toContain('type="checkbox"');
		expect(html).toContain('checked');
		expect(html).toContain('disabled');
		expect(html).not.toContain('type="text"');
	});
});
