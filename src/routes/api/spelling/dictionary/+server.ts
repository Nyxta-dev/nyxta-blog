import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { addSpellingWord, listSpellingWords } from '#lib/server/db';
import { MAX_DICTIONARY_WORDS, parseDictionaryWord } from '#lib/server/languageTool';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const body = (await request.json().catch(() => null)) as { word?: unknown } | null;
	const word = parseDictionaryWord(body?.word);
	if (!word) error(400, 'Ungültiges Wort');
	const existing = await listSpellingWords();
	if (!existing.includes(word) && existing.length >= MAX_DICTIONARY_WORDS) {
		error(409, `Das gemeinsame Wörterbuch ist voll (höchstens ${MAX_DICTIONARY_WORDS} Wörter).`);
	}
	await addSpellingWord(word, locals.session.author_handle);
	return json({ word }, { status: 201 });
};
