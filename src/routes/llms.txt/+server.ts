import type { RequestHandler } from './$types';
import { listPublishedPosts } from '$lib/server/db';
import { formatLlmsIndex, markdownResponse } from '$lib/server/agentMarkdown';

export const GET: RequestHandler = async () => {
	const posts = await listPublishedPosts();
	return markdownResponse(formatLlmsIndex(posts));
};
