import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { addSpellingWord } from '#lib/server/db';
import { parseDictionaryWord } from '#lib/server/languageTool';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const body = (await request.json().catch(() => null)) as { word?: unknown } | null;
	const word = parseDictionaryWord(body?.word);
	if (!word) error(400, 'Ungültiges Wort');
	await addSpellingWord(word, locals.session.author_handle);
	return json({ word }, { status: 201 });
};
