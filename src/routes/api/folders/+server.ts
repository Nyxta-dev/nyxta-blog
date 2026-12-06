import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createFolder, listFolders } from '#lib/server/db';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const folders = await listFolders();
	return json({ folders });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Ungültiges JSON');
	}

	const name = typeof body.name === 'string' ? body.name.trim() : '';
	if (!name) error(400, 'Ordnername darf nicht leer sein');

	const rawParent = body.parent_id;
	const parentId =
		rawParent === null || rawParent === undefined || rawParent === ''
			? null
			: Number.parseInt(String(rawParent), 10);
	if (parentId !== null && (!Number.isFinite(parentId) || parentId < 1)) {
		error(400, 'Ungültiger übergeordneter Ordner');
	}

	try {
		const folder = await createFolder({ name, parent_id: parentId });
		const folders = await listFolders();
		return json({ folder, folders }, { status: 201 });
	} catch (err) {
		error(400, err instanceof Error ? err.message : 'Ordner konnte nicht angelegt werden');
	}
};
