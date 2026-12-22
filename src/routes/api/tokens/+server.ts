import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { issueApiToken } from '#lib/server/auth';
import { listApiTokens, type ApiTokenRecord } from '#lib/server/db';

function toPublicToken({ id, name, created_at, expires_at }: ApiTokenRecord) {
	return { id, name, created_at, expires_at };
}

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const tokens = await listApiTokens(locals.session.author_handle);
	return json({ tokens: tokens.map(toPublicToken) });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
	const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : '';
	if (!name) error(400, 'Bitte einen Namen für das Token angeben');
	const { token, record } = await issueApiToken(locals.session, name);
	return json(
		{ token, record: toPublicToken(record) },
		{ status: 201, headers: { 'Cache-Control': 'no-store' } }
	);
};
