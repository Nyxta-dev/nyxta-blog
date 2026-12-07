import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	deleteTopic,
	listAllPosts,
	listConfiguredTopics,
	listFolders,
	updateTopic
} from '#lib/server/db';
import { getGitSyncStatus, syncPostToGit, syncTopicsToGit } from '#lib/server/gitSync';

function parseId(raw: string): number {
	const id = Number.parseInt(raw, 10);
	if (!Number.isFinite(id) || id < 1) error(400, 'Ungültige Themen-ID');
	return id;
}

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const id = parseId(params.id);
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Ungültiges JSON');
	}

	try {
		const beforeTopics = await listConfiguredTopics();
		const previous = beforeTopics.find((t) => t.id === id);
		const updated = await updateTopic(id, {
			name: typeof body.name === 'string' ? body.name : undefined,
			sort_order: typeof body.sort_order === 'number' ? body.sort_order : undefined
		});
		if (!updated) error(404, 'Thema nicht gefunden');
		const [topics, posts, folders] = await Promise.all([
			listConfiguredTopics(),
			listAllPosts(),
			listFolders()
		]);
		const gitSync = await syncTopicsToGit(topics, { actor: locals.session.author_handle });
		if (previous && previous.name !== updated.name) {
			const renamedLower = updated.name.toLowerCase();
			for (const post of posts) {
				if (post.topic.toLowerCase() === renamedLower) {
					await syncPostToGit(post, folders, { actor: locals.session.author_handle });
				}
			}
		}
		return json({ topic: updated, topics, posts, gitSync, gitSyncStatus: getGitSyncStatus() });
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		error(400, err instanceof Error ? err.message : 'Thema konnte nicht aktualisiert werden');
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const id = parseId(params.id);

	try {
		const ok = await deleteTopic(id);
		if (!ok) error(404, 'Thema nicht gefunden');
		const topics = await listConfiguredTopics();
		const gitSync = await syncTopicsToGit(topics, { actor: locals.session.author_handle });
		return json({ deleted: true, topics, gitSync, gitSyncStatus: getGitSyncStatus() });
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		error(409, err instanceof Error ? err.message : 'Thema konnte nicht gelöscht werden');
	}
};
