import { render } from 'svelte/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SECTION_CONFIGS, type ContentType } from '#lib/contentModel';
import type { Post } from '#lib/server/db';
import type { PageData } from './$types';
import Page from './+page.svelte';

vi.mock('$app/state', () => ({ page: { data: {}, url: new URL('https://nyxta.dev/') } }));

const dbMocks = vi.hoisted(() => ({
	getVisibleContentTypes: vi.fn<() => Promise<ContentType[]>>(),
	isDrawingUploadUrl: vi.fn<(url: string | null | undefined) => Promise<boolean>>(),
	listPublishedPosts: vi.fn<(filter?: unknown) => Promise<Post[]>>()
}));

vi.mock('#lib/server/db', () => dbMocks);

import { load } from './+page.server';

const entry = (type: ContentType, title: string, issue: number | null = null) => ({
	id: issue ?? 99,
	slug: title.toLowerCase(),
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

function makePost(overrides: Partial<Post> & Pick<Post, 'id' | 'slug' | 'title' | 'type'>): Post {
	return {
		excerpt: '',
		body_md: 'Kurzer Text.',
		topic: 'SOC',
		tags: [],
		status: 'published',
		issue_number: null,
		folder_id: 1,
		author_handle: 'cedric',
		author_name: 'Cedric',
		cover_image: null,
		cover_caption: null,
		published_at: '2026-12-28T10:00:00.000Z',
		created_at: '2026-12-28T10:00:00.000Z',
		updated_at: '2026-12-28T10:00:00.000Z',
		reviewed_at: '2026-12-28',
		review_interval: '6m',
		license: 'CC-BY-SA-4.0',
		related: [],
		sources: [],
		ai_assist: null,
		meta: {},
		old_slugs: [],
		draft_revision: null,
		...overrides
	};
}

/** What a reader without JavaScript gets. */
function html(
	entries: Array<ReturnType<typeof entry>>,
	initialQuery = '',
	sectionTypes: ContentType[] = [...new Set(entries.map((e) => e.type))]
) {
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
		sections: sectionTypes.map((type) => ({ ...SECTION_CONFIGS[type], count: 1 }))
	} as unknown as PageData;
	return render(Page, { props: { data } }).body.replace(/<!--.*?-->/g, '');
}

describe('start page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('searches with ?q= on the server, so the form works without JavaScript', () => {
		const out = html([entry('beitrag', 'Sysmon', 1), entry('beitrag', 'Phishing', 2)], 'sysmon');
		expect(out).toContain('href="/posts/sysmon"');
		expect(out).not.toContain('href="/posts/phishing"');
		expect(out).toContain('Suche: „sysmon“');
		expect(out).toContain('1 von 2 Beiträgen');
	});

	it('keeps the start page feed focused on blog posts even when other sections are visible', () => {
		const out = html([entry('beitrag', 'Sysmon', 7)], '', ['beitrag', 'use-case', 'regel']);
		expect(out).toMatch(/axis-value[^>]*>#07</);
		expect(out).not.toContain('Entwurf');
		expect(out).toContain('Neueste Beiträge');
		expect(out).not.toContain('Alle Inhalte');
	});

	it('lists the sections only when there is more than one', () => {
		expect(html([entry('beitrag', 'Sysmon', 1)], '', ['beitrag'])).not.toContain('href="/regeln"');
		expect(html([entry('beitrag', 'Sysmon', 1)], '', ['beitrag', 'regel'])).toContain(
			'href="/regeln"'
		);
	});

	it('keeps the target of the RSS links in articles', () => {
		expect(html([entry('beitrag', 'Sysmon', 1)])).toContain('id="rss"');
	});

	it('excludes published regel and use-case entries from the homepage feed, topics, and tags while keeping section counts', async () => {
		const blogPost = makePost({
			id: 1,
			slug: 'was-ist-ein-soc',
			title: 'Was ist ein SOC',
			type: 'beitrag',
			issue_number: 2,
			topic: 'SOC',
			tags: ['SOC']
		});
		const useCase = makePost({
			id: 10,
			slug: 'uc-siem-001',
			title: 'UC-SIEM-001',
			type: 'use-case',
			topic: 'Detection Engineering',
			tags: ['Elastic']
		});
		const rule = makePost({
			id: 13,
			slug: 'elastic-regel-index-delete',
			title: 'Elastic-Regel Index-Löschung',
			type: 'regel',
			topic: 'Detection Engineering',
			tags: ['KQL']
		});

		dbMocks.getVisibleContentTypes.mockResolvedValue(['beitrag', 'use-case', 'regel']);
		dbMocks.listPublishedPosts.mockResolvedValue([rule, useCase, blogPost]);
		dbMocks.isDrawingUploadUrl.mockResolvedValue(false);

		const result = await load({
			url: new URL('https://nyxta.dev/')
		} as Parameters<typeof load>[0]);
		if (!result) throw new Error('Expected homepage load result');

		expect(result.lead?.slug).toBe('was-ist-ein-soc');
		expect(result.archive).toEqual([]);
		expect(result.totalPublished).toBe(1);
		expect(result.topics).toEqual([{ topic: 'SOC', count: 1 }]);
		expect(result.tags).toEqual([{ tag: 'SOC', count: 1 }]);
		expect(
			result.sections.map((s: { type: ContentType; count: number }) => ({
				type: s.type,
				count: s.count
			}))
		).toEqual([
			{ type: 'beitrag', count: 1 },
			{ type: 'use-case', count: 1 },
			{ type: 'regel', count: 1 }
		]);
	});

	it('queries only beitrag entries when a topic or tag filter is active on the homepage', async () => {
		const blogPost = makePost({
			id: 1,
			slug: 'was-ist-ein-soc',
			title: 'Was ist ein SOC',
			type: 'beitrag',
			issue_number: 2,
			topic: 'SOC',
			tags: ['SOC']
		});
		dbMocks.getVisibleContentTypes.mockResolvedValue(['beitrag', 'regel']);
		dbMocks.listPublishedPosts.mockResolvedValue([blogPost]);
		dbMocks.isDrawingUploadUrl.mockResolvedValue(false);

		await load({
			url: new URL('https://nyxta.dev/?topic=SOC')
		} as Parameters<typeof load>[0]);

		expect(dbMocks.listPublishedPosts).toHaveBeenCalledWith({
			type: 'beitrag',
			topic: 'SOC',
			tag: undefined
		});
	});
});
