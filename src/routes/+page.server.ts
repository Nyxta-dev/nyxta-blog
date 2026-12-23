import type { PageServerLoad } from './$types';
import { getVisibleContentTypes, isDrawingUploadUrl, listPublishedPosts } from '#lib/server/db';
import { estimateReadingMinutes, renderMarkdownWithHeadings } from '#lib/server/markdown';
import { SECTION_CONFIGS, contentUrlForItem, type ContentType } from '#lib/contentModel';

const socSections = [
	{ id: 'team-charter-und-rollen', label: 'Welche Aufgaben hat ein SOC-Team?' },
	{ id: 'werkzeuge-und-ki', label: 'Was ist ein SIEM?' }
];

export const load: PageServerLoad = async ({ url }) => {
	const activeTopic = url.searchParams.get('topic')?.trim() || '';
	const activeTag = url.searchParams.get('tag')?.trim() || '';
	const initialQuery = url.searchParams.get('q')?.trim() || '';
	const hasFilter = Boolean(activeTopic || activeTag);

	const [visibleTypes, rawPosts, rawAllPublished] = await Promise.all([
		getVisibleContentTypes(),
		listPublishedPosts({
			topic: activeTopic || undefined,
			tag: activeTag || undefined
		}),
		hasFilter ? listPublishedPosts() : Promise.resolve(null)
	]);

	const visibleSet = new Set<ContentType>(visibleTypes);
	const posts = rawPosts.filter((p) => visibleSet.has(p.type));
	const allForCounts = (rawAllPublished ?? rawPosts).filter((p) => visibleSet.has(p.type));

	const topicMap = new Map<string, number>();
	const tagMap = new Map<string, number>();
	for (const p of allForCounts) {
		if (p.topic) topicMap.set(p.topic, (topicMap.get(p.topic) || 0) + 1);
		for (const tg of p.tags ?? []) {
			tagMap.set(tg, (tagMap.get(tg) || 0) + 1);
		}
	}
	const topics = [...topicMap.entries()]
		.map(([topic, count]) => ({ topic, count }))
		.sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic, 'de'));
	const tags = [...tagMap.entries()]
		.map(([tag, count]) => ({ tag, count }))
		.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'de'));

	const sections = visibleTypes.map((type) => ({
		...SECTION_CONFIGS[type],
		count: allForCounts.filter((p) => p.type === type).length
	}));

	const enriched = posts.map((p) => ({
		...p,
		url: contentUrlForItem(p),
		sectionSingular: SECTION_CONFIGS[p.type].singular,
		readingMinutes: estimateReadingMinutes(p.body_md)
	}));

	// Deep links are only useful while the target and its headings are public.
	const soc = !hasFilter && !initialQuery
		? enriched.find((p) => p.type === 'beitrag' && p.slug === 'was-ist-ein-security-operation-center')
		: undefined;
	const headings = soc ? renderMarkdownWithHeadings(soc.body_md).headings : [];
	const socLinks = soc
		? socSections
				.filter(({ id }) => headings.some((heading) => heading.id === id))
				.map(({ id, label }) => ({ label, href: soc.url + '#' + id }))
		: [];

	return {
		socLinks,
		activeTopic,
		activeTag,
		initialQuery,
		totalPublished: allForCounts.length,
		lead: enriched[0]
			? { ...enriched[0], coverIsDrawing: await isDrawingUploadUrl(enriched[0].cover_image) }
			: null,
		archive: enriched.slice(1),
		topics,
		tags,
		sections
	};
};
