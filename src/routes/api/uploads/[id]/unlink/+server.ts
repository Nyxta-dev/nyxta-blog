import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { unlinkDrawingUpload } from '#lib/server/db';

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const id = params.id.replace(/[^a-zA-Z0-9._-]/g, '');
	if (!id || id !== params.id) {
		error(400, 'Ungültige Upload-ID');
	}

	const updated = await unlinkDrawingUpload(id);
	if (!updated) {
		error(404, 'Upload nicht gefunden');
	}
	return json({ ok: true, id });
};
