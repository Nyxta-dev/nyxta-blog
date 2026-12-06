import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { deletePost, getPostById, listFolders, updatePost } from '#lib/server/db';
import { collabHub } from '#lib/server/collab';
import { sanitizeCoverImageUrl } from '#lib/server/security';
import { normalizeTags } from '#lib/tags';
import {
	buildGitPostPath,
	deletePostFromGit,
	getGitSyncStatus,
	syncPostToGit
} from '#lib/server/gitSync';

function parseId(raw: string): number {
	const id = Number.parseInt(raw, 10);
	if (!Number.isFinite(id) || id < 1) error(400, 'Ungültige Beitrags-ID');
	return id;
}

function parseOptionalFolderId(body: Record<string, unknown>): number | null | undefined {
	if (!('folder_id' in body)) return undefined;
	const raw = body.folder_id;
	if (raw === null || raw === undefined || raw === '') return null;
	const n = Number.parseInt(String(raw), 10);
	return Number.isFinite(n) && n > 0 ? n : null;
}

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const post = await getPostById(parseId(params.id));
	if (!post) error(404, 'Beitrag nicht gefunden');
	return json({ post });
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const id = parseId(params.id);
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Ungültiges JSON');
	}

	const [before, folders] = await Promise.all([getPostById(id), listFolders()]);
	if (!before) error(404, 'Beitrag nicht gefunden');
	const previousPath = buildGitPostPath(before, folders);

	const updated = await updatePost(id, {
		slug: typeof body.slug === 'string' ? body.slug : undefined,
		title: typeof body.title === 'string' ? body.title : undefined,
		excerpt: typeof body.excerpt === 'string' ? body.excerpt : undefined,
		body_md: typeof body.body_md === 'string' ? body.body_md : undefined,
		topic: typeof body.topic === 'string' ? body.topic : undefined,
		tags: 'tags' in body ? normalizeTags(body.tags) : undefined,
		folder_id: parseOptionalFolderId(body),
		cover_image: 'cover_image' in body ? sanitizeCoverImageUrl(body.cover_image) : undefined,
		cover_caption:
			body.cover_caption === null || typeof body.cover_caption === 'string'
				? body.cover_caption
				: undefined,
		status: body.status === 'published' || body.status === 'draft' ? body.status : undefined
	});
	if (!updated) error(404, 'Beitrag nicht gefunden');

	const isAutosave = body.autosave === true;
	const gitSync = isAutosave
		? { skipped: true, reason: 'autosave' }
		: await syncPostToGit(updated, folders, {
				previousPath,
				actor: locals.session.author_handle
			});
	collabHub.notifySaved(updated, locals.session.author_name);

	return json({ post: updated, gitSync, gitSyncStatus: getGitSyncStatus() });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const id = parseId(params.id);
	const [before, folders] = await Promise.all([getPostById(id), listFolders()]);
	if (!before) error(404, 'Beitrag nicht gefunden');

	const ok = await deletePost(id);
	if (!ok) error(404, 'Beitrag nicht gefunden');
	collabHub.resetRoom(id, 'deleted');

	const gitSync = await deletePostFromGit(before, folders, {
		actor: locals.session.author_handle
	});

	return json({ deleted: true, gitSync, gitSyncStatus: getGitSyncStatus() });
};
