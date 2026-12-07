import type { PageServerLoad } from './$types';
import { listPublishedPosts, listTags, listTopics } from '#lib/server/db';
import { estimateReadingMinutes } from '#lib/server/markdown';
import { CONTENT_TYPES, SECTION_CONFIGS, contentUrlForItem } from '#lib/contentModel';

export const load: PageServerLoad = async ({ url }) => {
	const activeTopic = url.searchParams.get('topic')?.trim() || '';
	const activeTag = url.searchParams.get('tag')?.trim() || '';
	const initialQuery = url.searchParams.get('q')?.trim() || '';
	const hasFilter = Boolean(activeTopic || activeTag);

	const [posts, topics, tags, allPublished] = await Promise.all([
		listPublishedPosts({
			topic: activeTopic || undefined,
			tag: activeTag || undefined
		}),
		listTopics(),
		listTags(),
		hasFilter ? listPublishedPosts() : Promise.resolve(null)
	]);

	const allForCounts = allPublished ?? posts;
	const sections = CONTENT_TYPES.map((type) => ({
		...SECTION_CONFIGS[type],
		count: allForCounts.filter((p) => p.type === type).length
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
		totalPublished: allForCounts.length,
		lead: enriched[0] ?? null,
		archive: enriched.slice(1),
		topics,
		tags,
		sections
	};
};
