import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listAllPosts, listFolders } from '#lib/server/db';
import {
	getGitSyncStatus,
	pullAllPostsFromGit,
	syncAllPostsToGit
} from '#lib/server/gitSync';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	return json({ status: getGitSyncStatus() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');

	let body: { direction?: unknown; pruneOrphans?: unknown } = {};
	try {
		const raw = await request.text();
		if (raw.trim()) {
			const parsed = JSON.parse(raw);
			if (parsed && typeof parsed === 'object') {
				body = parsed as { direction?: unknown; pruneOrphans?: unknown };
			}
		}
	} catch {
		error(400, 'Ungültige Anfrage');
	}

	if (body.direction === 'pull') {
		const result = await pullAllPostsFromGit({
			defaultAuthorName: locals.session.author_name,
			defaultAuthorHandle: locals.session.author_handle
		});
		const [posts, folders] = await Promise.all([listAllPosts(), listFolders()]);
		return json({ direction: 'pull', ...result, posts, folders });
	}

	const [posts, folders] = await Promise.all([listAllPosts(), listFolders()]);
	const result = await syncAllPostsToGit(posts, folders, {
		actor: locals.session.author_handle,
		pruneOrphans: body.pruneOrphans === true
	});
	return json({ direction: 'push', ...result });
};
