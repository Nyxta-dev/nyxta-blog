import type { PageServerLoad } from './$types';
import { listPublishedPosts, listTopics } from '#lib/server/db';
import { estimateReadingMinutes } from '#lib/server/markdown';

export const load: PageServerLoad = async ({ url }) => {
	const activeTopic = url.searchParams.get('topic')?.trim() || '';
	const initialQuery = url.searchParams.get('q')?.trim() || '';
	const [posts, topics, allPublished] = await Promise.all([
		listPublishedPosts(activeTopic || undefined),
		listTopics(),
		activeTopic ? listPublishedPosts() : Promise.resolve(null)
	]);

	const enriched = posts.map((p) => ({
		...p,
		readingMinutes: estimateReadingMinutes(p.body_md)
	}));

	return {
		activeTopic,
		initialQuery,
		totalPublished: allPublished ? allPublished.length : enriched.length,
		lead: enriched[0] ?? null,
		archive: enriched.slice(1),
		topics
	};
};
