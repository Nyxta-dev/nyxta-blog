import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { issueApiToken } from '#lib/server/auth';
import { listApiTokens, normalizeApiTokenScope, type ApiTokenRecord } from '#lib/server/db';

const MAX_TOKENS_PER_USER = 10;

function toPublicToken({ id, name, scope, created_at, expires_at }: ApiTokenRecord) {
	return { id, name, scope, created_at, expires_at };
}

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const tokens = await listApiTokens(locals.session.author_handle);
	return json({ tokens: tokens.map(toPublicToken) });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const body = (await request.json().catch(() => null)) as {
		name?: unknown;
		scope?: unknown;
	} | null;
	const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : '';
	if (!name) error(400, 'Bitte einen Namen für das Token angeben');
	if ((await listApiTokens(locals.session.author_handle)).length >= MAX_TOKENS_PER_USER) {
		error(409, `Mehr als ${MAX_TOKENS_PER_USER} gültige Tokens sind nicht möglich. Bitte zuerst eines widerrufen.`);
	}
	const { token, record } = await issueApiToken(
		locals.session,
		name,
		normalizeApiTokenScope(body?.scope)
	);
	return json(
		{ token, record: toPublicToken(record) },
		{ status: 201, headers: { 'Cache-Control': 'no-store' } }
	);
};
