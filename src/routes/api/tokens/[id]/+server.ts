import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { deleteApiToken } from '#lib/server/db';

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const deleted = await deleteApiToken(params.id, locals.session.author_handle);
	if (!deleted) error(404, 'Token nicht gefunden');
	return json({ deleted: true });
};
