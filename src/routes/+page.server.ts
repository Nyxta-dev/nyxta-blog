import type { PageServerLoad } from './$types';
import { listPublishedPosts, listTags, listTopics } from '#lib/server/db';
import { estimateReadingMinutes } from '#lib/server/markdown';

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

	const enriched = posts.map((p) => ({
		...p,
		readingMinutes: estimateReadingMinutes(p.body_md)
	}));

	return {
		activeTopic,
		activeTag,
		initialQuery,
		totalPublished: allPublished ? allPublished.length : enriched.length,
		lead: enriched[0] ?? null,
		archive: enriched.slice(1),
		topics,
		tags
	};
};
