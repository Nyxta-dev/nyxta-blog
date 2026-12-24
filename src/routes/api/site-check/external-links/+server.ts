import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPostById } from '#lib/server/db';
import { runExternalLinkCheck } from '#lib/server/siteCheck';

let running = false;

/** Requests foreign servers, so it only runs on demand and never twice at the same time. */
export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const body = (await request.json().catch(() => null)) as { postId?: unknown } | null;
	if (!body || typeof body !== 'object') error(400, 'Ungültige Anfrage');
	const postId = body.postId === undefined ? undefined : Number(body.postId);
	if (postId !== undefined && !(Number.isInteger(postId) && (await getPostById(postId)))) {
		error(404, 'Beitrag nicht gefunden');
	}
	if (running) error(409, 'Es läuft schon eine Prüfung externer Links. Bitte kurz warten.');
	running = true;
	try {
		return json(await runExternalLinkCheck({ postId }));
	} finally {
		running = false;
	}
};
