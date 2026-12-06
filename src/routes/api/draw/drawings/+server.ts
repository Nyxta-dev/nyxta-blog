import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createDrawDrawing, getDrawPublicStatus, listDrawDrawings } from '#lib/server/draw';
import type { DrawSpace } from '#lib/drawTypes';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');

	const status = getDrawPublicStatus();
	if (!status.configured) {
		return json({
			configured: false,
			publicUrl: null,
			canAccessTeam: false,
			drawings: [],
			folders: []
		});
	}

	const rawSpace = url.searchParams.get('space')?.trim();
	const space: DrawSpace | undefined =
		rawSpace === 'private' || rawSpace === 'team' ? rawSpace : undefined;
	const q = url.searchParams.get('q')?.trim() || undefined;

	const result = await listDrawDrawings(locals.session.author_email, { space, q });
	if (!result.ok) {
		return json(
			{
				configured: true,
				publicUrl: status.publicUrl,
				error: result.code,
				message: result.message
			},
			{ status: result.status }
		);
	}

	return json({
		configured: true,
		publicUrl: status.publicUrl,
		canAccessTeam: result.data.canAccessTeam,
		drawings: result.data.drawings,
		folders: result.data.folders
	});
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');

	let body: { name?: unknown; space?: unknown; folderId?: unknown };
	try {
		body = (await request.json()) as { name?: unknown; space?: unknown; folderId?: unknown };
	} catch {
		error(400, 'Ungültiges JSON');
	}

	const name = typeof body.name === 'string' ? body.name.trim() : '';
	if (!name || name.length > 200) {
		error(400, 'Bitte gib einen Namen für das Drawing ein (1–200 Zeichen).');
	}
	const space: DrawSpace = body.space === 'team' ? 'team' : 'private';
	const folderId = typeof body.folderId === 'string' && body.folderId.trim() ? body.folderId.trim() : null;

	const result = await createDrawDrawing(locals.session.author_email, {
		name,
		space,
		folderId
	});
	if (!result.ok) {
		return json({ error: result.code, message: result.message }, { status: result.status });
	}

	return json({ drawing: result.data }, { status: 201 });
};
