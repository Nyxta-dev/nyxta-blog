import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { reorderTopics } from '#lib/server/db';
import { getGitSyncStatus, syncTopicsToGit } from '#lib/server/gitSync';

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	let body: { orderedIds?: unknown };
	try {
		body = (await request.json()) as { orderedIds?: unknown };
	} catch {
		error(400, 'Ungültiges JSON');
	}
	if (!Array.isArray(body.orderedIds)) {
		error(400, 'orderedIds muss ein Array sein');
	}
	const ids = body.orderedIds
		.map((v) => Number.parseInt(String(v), 10))
		.filter((n) => Number.isFinite(n) && n > 0);
	const topics = await reorderTopics(ids);
	const gitSync = await syncTopicsToGit(topics, { actor: locals.session.author_handle });
	return json({ topics, gitSync, gitSyncStatus: getGitSyncStatus() });
};
