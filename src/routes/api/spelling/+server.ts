import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listSpellingWords } from '#lib/server/db';
import {
	checkSpelling,
	createDictionary,
	getLanguageToolUrl,
	MAX_SPELLING_CHARS,
	MAX_SPELLING_TEXTS
} from '#lib/server/languageTool';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const url = getLanguageToolUrl();
	if (!url) error(503, 'LanguageTool ist nicht konfiguriert.');

	const body = (await request.json().catch(() => null)) as { texts?: unknown } | null;
	const texts = body?.texts;
	if (!Array.isArray(texts) || !texts.every((t) => typeof t === 'string')) {
		error(400, 'Ungültige Anfrage');
	}
	if (texts.length > MAX_SPELLING_TEXTS) {
		error(413, 'Zu viele Textabschnitte in einer Anfrage.');
	}
	if (texts.reduce((sum, t) => sum + t.length, 0) > MAX_SPELLING_CHARS) {
		error(413, 'Der Text ist zu lang.');
	}

	const dictionary = createDictionary(await listSpellingWords());
	try {
		return json({ results: await checkSpelling(url, texts, dictionary) });
	} catch (err) {
		console.warn('LanguageTool nicht erreichbar:', err instanceof Error ? err.message : err);
		error(503, 'LanguageTool ist nicht erreichbar.');
	}
};
