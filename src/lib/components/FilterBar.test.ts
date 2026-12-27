import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { countLabel } from '#lib/entries';
import { libraryFilters } from '#lib/filters';
import FilterBar from './FilterBar.svelte';

vi.mock('$app/state', () => ({
	page: { url: new URL('https://nyxta.dev/suche?q=siem&topic=SOC&tag=Glossar') }
}));

/** What a reader without JavaScript gets. */
function html({ query = '', topic = '', tag = '' } = {}) {
	const { body } = render(FilterBar, {
		props: {
			action: '/suche',
			label: 'Inhalte filtern',
			query,
			placeholder: 'z. B. Sysmon',
			fields: libraryFilters({
				activeTopic: topic,
				activeFolder: '',
				activeTag: tag,
				activeMitre: '',
				topics: [{ topic: 'SOC', count: 2 }],
				folderOptions: [{ value: 'grundlagen', label: 'Grundlagen', count: 1 }],
				tags: [{ tag: 'Glossar', count: 1 }],
				mitreTechniques: [{ technique: 'T1059', count: 1 }]
			}),
			active: Boolean(query || topic || tag),
			count: countLabel(1, 2, Boolean(query || topic || tag), 'Inhalt', 'Inhalte')
		}
	});
	return body.replace(/<!--.*?-->/g, '');
}

describe('FilterBar', () => {
	it('is a plain GET form with every filter, so it works without JavaScript (#9)', () => {
		const out = html({ query: 'siem', topic: 'SOC' });
		expect(out).toMatch(/<form[^>]* method="GET" action="\/suche"/);
		expect(out.match(/ name="[^"]+"/g)).toEqual([
			' name="q"',
			' name="topic"',
			' name="folder"',
			' name="tag"',
			' name="mitre"'
		]);
		expect(out).toMatch(/name="q" value="siem"/);
		expect(out).toMatch(/<option value="SOC" selected/);
		expect(out).toContain('1 von 2 Inhalten');
	});

	it('starts with the further filters closed unless one of them is set', () => {
		expect(html({ topic: 'SOC' })).toMatch(/<details class="filter-more[^"]*">/);
		expect(html({ tag: 'Glossar' })).toMatch(/<details class="filter-more[^"]*" open/);
	});

	it('links each active filter to the same list without it', () => {
		const out = html({ query: 'siem', topic: 'SOC', tag: 'Glossar' });
		expect(out).toContain('href="/suche?topic=SOC&amp;tag=Glossar"');
		expect(out).toContain('href="/suche?q=siem&amp;tag=Glossar"');
		expect(out).toContain('href="/suche?q=siem&amp;topic=SOC"');
		expect(html()).not.toContain('Aktive Filter');
	});
});
