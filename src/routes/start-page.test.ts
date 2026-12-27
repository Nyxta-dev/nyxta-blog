import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { SECTION_CONFIGS, type ContentType } from '#lib/contentModel';
import type { PageData } from './$types';
import Page from './+page.svelte';

vi.mock('$app/state', () => ({ page: { data: {}, url: new URL('https://nyxta.dev/') } }));

const entry = (type: ContentType, title: string, issue: number | null = null) => ({
	type,
	title,
	url: `${SECTION_CONFIGS[type].path}/${title.toLowerCase()}`,
	excerpt: '',
	topic: 'SOC',
	tags: [],
	author_name: 'Cedric Selkmann',
	published_at: '2026-12-23T10:00:00.000Z',
	readingMinutes: 2,
	issue_number: issue,
	cover_image: null,
	coverIsDrawing: false
});

/** What a reader without JavaScript gets. */
function html(entries: Array<ReturnType<typeof entry>>, initialQuery = '') {
	const types = [...new Set(entries.map((e) => e.type))];
	const data = {
		site: { url: 'https://nyxta.dev' },
		activeTopic: '',
		activeTag: '',
		initialQuery,
		totalPublished: entries.length,
		lead: entries[0],
		archive: entries.slice(1),
		topics: [{ topic: 'SOC', count: entries.length }],
		tags: [],
		sections: types.map((type) => ({ ...SECTION_CONFIGS[type], count: 1 }))
	} as unknown as PageData;
	return render(Page, { props: { data } }).body.replace(/<!--.*?-->/g, '');
}

describe('start page', () => {
	it('searches with ?q= on the server, so the form works without JavaScript', () => {
		const out = html([entry('beitrag', 'Sysmon', 1), entry('beitrag', 'Phishing', 2)], 'sysmon');
		expect(out).toContain('href="/posts/sysmon"');
		expect(out).not.toContain('href="/posts/phishing"');
		expect(out).toContain('Suche: „sysmon“');
		expect(out).toContain('1 von 2 Beiträgen');
	});

	it('names published entries without an issue number by their type, not as drafts', () => {
		const out = html([entry('regel', 'Login'), entry('beitrag', 'Sysmon', 7)]);
		expect(out).toMatch(/axis-value[^>]*>Regel</);
		expect(out).toMatch(/axis-value[^>]*>#07</);
		expect(out).not.toContain('Entwurf');
		expect(out).toContain('Alle Inhalte');
	});

	it('lists the sections only when there is more than one', () => {
		expect(html([entry('beitrag', 'Sysmon', 1)])).not.toContain('href="/regeln"');
		expect(html([entry('beitrag', 'Sysmon', 1), entry('regel', 'Login')])).toContain('href="/regeln"');
	});

	it('keeps the target of the RSS links in articles', () => {
		expect(html([entry('beitrag', 'Sysmon', 1)])).toContain('id="rss"');
	});
});
