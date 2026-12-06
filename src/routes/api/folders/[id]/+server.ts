import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { deleteFolder, listAllPosts, listFolders, updateFolder } from '#lib/server/db';
import { buildGitPostPath, syncPostToGit } from '#lib/server/gitSync';

function parseId(raw: string): number {
	const id = Number.parseInt(raw, 10);
	if (!Number.isFinite(id) || id < 1) error(400, 'Ungültige Ordner-ID');
	return id;
}

async function resyncMovedPosts(
	previousPaths: Map<number, string>,
	actor: string
): Promise<void> {
	const [posts, folders] = await Promise.all([listAllPosts(), listFolders()]);
	for (const post of posts) {
		const prev = previousPaths.get(post.id);
		const next = buildGitPostPath(post, folders);
		if (prev && prev !== next) {
			await syncPostToGit(post, folders, { previousPath: prev, actor });
		}
	}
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

	const [beforePosts, beforeFolders] = await Promise.all([listAllPosts(), listFolders()]);
	const previousPaths = new Map(
		beforePosts.map((p) => [p.id, buildGitPostPath(p, beforeFolders)])
	);

	const parentId =
		!('parent_id' in body)
			? undefined
			: body.parent_id === null || body.parent_id === ''
				? null
				: Number.parseInt(String(body.parent_id), 10);

	if (parentId !== undefined && parentId !== null && (!Number.isFinite(parentId) || parentId < 1)) {
		error(400, 'Ungültiger übergeordneter Ordner');
	}

	try {
		const folder = await updateFolder(id, {
			name: typeof body.name === 'string' ? body.name : undefined,
			parent_id: parentId
		});
		if (!folder) error(404, 'Ordner nicht gefunden');

		await resyncMovedPosts(previousPaths, locals.session.author_handle);
		const folders = await listFolders();
		return json({ folder, folders });
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		error(400, err instanceof Error ? err.message : 'Ordner konnte nicht aktualisiert werden');
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const id = parseId(params.id);

	const [beforePosts, beforeFolders] = await Promise.all([listAllPosts(), listFolders()]);
	const previousPaths = new Map(
		beforePosts.map((p) => [p.id, buildGitPostPath(p, beforeFolders)])
	);

	const deleted = await deleteFolder(id);
	if (!deleted) error(404, 'Ordner nicht gefunden');

	await resyncMovedPosts(previousPaths, locals.session.author_handle);
	const [folders, posts] = await Promise.all([listFolders(), listAllPosts()]);
	return json({ deleted: true, folders, posts });
};
