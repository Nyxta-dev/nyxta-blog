import type { RequestHandler } from './$types';
import { listFolders, listPublishedPosts } from '#lib/server/db';
import { formatLlmsFull, markdownResponse } from '#lib/server/agentMarkdown';
import { buildFolderBreadcrumb } from '#lib/folders';

export const GET: RequestHandler = async () => {
	const [posts, folders] = await Promise.all([listPublishedPosts(), listFolders()]);
	return markdownResponse(
		formatLlmsFull(posts, undefined, (folderId) => buildFolderBreadcrumb(folderId, folders) || null)
	);
};
