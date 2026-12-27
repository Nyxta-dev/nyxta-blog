import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { ArticleHeading } from '#lib/server/markdown';
import TocBar from './TocBar.svelte';

const headings: ArticleHeading[] = [
	{ depth: 2, id: 'definition', text: 'Definition' },
	{ depth: 3, id: 'rollen', text: 'Rollen' }
];

function html(activeId = '') {
	const { body } = render(TocBar, { props: { headings, activeId } });
	return body.replace(/<!--.*?-->/g, '');
}

describe('TocBar', () => {
	it('is a normal closed list without JavaScript, because nothing could close it after a jump', () => {
		const out = html();
		expect(out).toMatch(/<details class="toc-mobile[^"]*">/);
		expect(out).not.toContain('toc-mobile--sticky');
		expect(out.match(/href="#[^"]+"/g)).toEqual(['href="#definition"', 'href="#rollen"']);
	});

	it('names the section the reader is in, before that the number of sections', () => {
		expect(html()).toMatch(/toc-current[^>]*>2 Abschnitte</);
		const out = html('rollen');
		expect(out).toMatch(/toc-current[^>]*>Rollen</);
		expect(out.match(/aria-current="location"/g)).toHaveLength(1);
	});
});
