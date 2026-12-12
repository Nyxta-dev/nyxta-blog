import type { RequestHandler } from './$types';
import { getVisibleContentTypes, listFolders, listPublishedPosts } from '#lib/server/db';
import { formatLlmsFull, markdownResponse } from '#lib/server/agentMarkdown';
import { buildFolderBreadcrumb } from '#lib/folders';

export const GET: RequestHandler = async () => {
	const [posts, folders, visibleTypes] = await Promise.all([
		listPublishedPosts(),
		listFolders(),
		getVisibleContentTypes()
	]);
	const visibleSet = new Set(visibleTypes);
	return markdownResponse(
		formatLlmsFull(
			posts.filter((p) => visibleSet.has(p.type)),
			undefined,
			(folderId) => buildFolderBreadcrumb(folderId, folders) || null
		)
	);
};
