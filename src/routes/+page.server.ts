import type { PageServerLoad } from './$types';
import { getVisibleContentTypes, isDrawingUploadUrl, listPublishedPosts } from '#lib/server/db';
import { estimateReadingMinutes } from '#lib/server/markdown';
import { SECTION_CONFIGS, contentUrlForItem, type ContentType } from '#lib/contentModel';

export const load: PageServerLoad = async ({ url }) => {
	const activeTopic = url.searchParams.get('topic')?.trim() || '';
	const activeTag = url.searchParams.get('tag')?.trim() || '';
	const initialQuery = url.searchParams.get('q')?.trim() || '';
	const hasFilter = Boolean(activeTopic || activeTag);

	const [visibleTypes, rawBlogPosts, rawAllPublished] = await Promise.all([
		getVisibleContentTypes(),
		hasFilter
			? listPublishedPosts({
					type: 'beitrag',
					topic: activeTopic || undefined,
					tag: activeTag || undefined
				})
			: Promise.resolve(null),
		listPublishedPosts()
	]);

	const visibleSet = new Set<ContentType>(visibleTypes);
	const allVisible = rawAllPublished.filter((p) => visibleSet.has(p.type));
	const allBlogPosts = visibleSet.has('beitrag')
		? allVisible.filter((p) => p.type === 'beitrag')
		: [];
	const posts = visibleSet.has('beitrag') ? (rawBlogPosts ?? allBlogPosts) : [];

	const topicMap = new Map<string, number>();
	const tagMap = new Map<string, number>();
	for (const p of allBlogPosts) {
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
		count: allVisible.filter((p) => p.type === type).length
	}));

	const enriched = posts.map((p) => ({
		...p,
		url: contentUrlForItem(p),
		sectionSingular: SECTION_CONFIGS[p.type].singular,
		readingMinutes: estimateReadingMinutes(p.body_md)
	}));

	return {
		activeTopic,
		activeTag,
		initialQuery,
		totalPublished: allBlogPosts.length,
		lead: enriched[0]
			? { ...enriched[0], coverIsDrawing: await isDrawingUploadUrl(enriched[0].cover_image) }
			: null,
		archive: enriched.slice(1),
		topics,
		tags,
		sections
	};
};
