import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listAllPosts, listFolders } from '#lib/server/db';
import { getGitSyncStatus, syncAllPostsToGit } from '#lib/server/gitSync';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	return json({ status: getGitSyncStatus() });
};

export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const [posts, folders] = await Promise.all([listAllPosts(), listFolders()]);
	const result = await syncAllPostsToGit(posts, folders, {
		actor: locals.session.author_handle,
		pruneOrphans: true
	});
	return json(result);
};
