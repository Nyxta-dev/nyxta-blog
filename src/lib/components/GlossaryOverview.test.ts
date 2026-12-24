import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { SECTION_CONFIGS } from '#lib/contentModel';
import { groupGlossary } from '#lib/glossaryIndex';
import GlossaryOverview from './GlossaryOverview.svelte';

vi.mock('$app/state', () => ({ page: { data: {}, url: new URL('https://nyxta.dev/glossar') } }));

function html(titles: string[], overrides: Record<string, unknown> = {}) {
	const { body } = render(GlossaryOverview, {
		props: {
			section: SECTION_CONFIGS.glossar,
			groups: groupGlossary(
				titles.map((title) => ({
					slug: title.toLowerCase(),
					title,
					url: `/glossar/${title.toLowerCase()}`,
					englishName: 'English name',
					short: 'Kurz & <b>knapp</b>'
				}))
			),
			count: titles.length,
			totalInSection: titles.length,
			activeTopic: '',
			activeQuery: '',
			hasActiveFilter: false,
			topics: [],
			session: null,
			...overrides
		}
	});
	return body;
}

describe('GlossaryOverview', () => {
	it('links only letters with entries and gives each a jump target', () => {
		const out = html(['SIEM', '2FA']);
		expect(out.match(/href="#[^"]+"/g)).toEqual(['href="#buchstabe-s"', 'href="#buchstabe-0-9"']);
		expect(out).toContain('id="buchstabe-s"');
		expect(out).toContain('id="buchstabe-0-9"');
		expect(out.match(/letter--empty/g)).toHaveLength(25);
		expect(out).toContain('href="/glossar/siem"');
		expect(out).toContain('English name');
		expect(out).toContain('Kurz &amp; &lt;b>knapp&lt;/b>');
	});

	it('tells an empty glossary from a search without results', () => {
		const empty = html([], { hasActiveFilter: true, activeQuery: 'siem' });
		expect(empty).toContain(SECTION_CONFIGS.glossar.emptyHeadline);
		expect(empty).not.toContain('<form');

		const noMatch = html([], { totalInSection: 12, hasActiveFilter: true, activeQuery: 'xyz' });
		expect(noMatch).toContain('Keine Begriffe gefunden');
		expect(noMatch).toContain('Zu „xyz“');
		expect(noMatch).toContain('0 von 12 Begriffen');
		expect(noMatch).toContain('value="xyz"');
		expect(noMatch).not.toContain('class="letter-bar');
	});
});
