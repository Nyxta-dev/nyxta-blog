import type { RequestHandler } from './$types';
import { getVisibleContentTypes, listPublishedPosts } from '#lib/server/db';
import { formatLlmsIndex, markdownResponse } from '#lib/server/agentMarkdown';

export const GET: RequestHandler = async () => {
	const [posts, visibleTypes] = await Promise.all([listPublishedPosts(), getVisibleContentTypes()]);
	const visibleSet = new Set(visibleTypes);
	return markdownResponse(
		formatLlmsIndex(
			posts.filter((p) => visibleSet.has(p.type)),
			undefined,
			{ visibleTypes }
		)
	);
};
