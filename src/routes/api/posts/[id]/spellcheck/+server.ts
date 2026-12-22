import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPostById, listSpellingWords, replaceOpenSpellcheckComments } from '#lib/server/db';
import { collabHub } from '#lib/server/collab';
import { createDictionary, isKnownWord } from '#lib/server/languageTool';
import {
	AI_SPELLCHECK_AUTHOR_HANDLE,
	AI_SPELLCHECK_AUTHOR_NAME,
	SpellcheckError,
	runSpellcheck
} from '#lib/server/spellcheck';

function parsePostId(raw: string): number {
	const id = Number(raw);
	if (!Number.isInteger(id) || id <= 0) {
		throw error(400, 'Ungültige Beitrags-ID.');
	}
	return id;
}

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.session) throw error(401, 'Nicht angemeldet.');

	const postId = parsePostId(params.id);
	const post = await getPostById(postId);
	if (!post) throw error(404, 'Beitrag nicht gefunden.');

	let payload: { body_md?: unknown; title?: unknown } = {};
	try {
		const text = await request.text();
		if (text.trim()) {
			payload = JSON.parse(text) as { body_md?: unknown; title?: unknown };
		}
	} catch {
		throw error(400, 'Ungültige Anfrage.');
	}

	const bodyMd = typeof payload.body_md === 'string' ? payload.body_md : post.body_md;
	const title = typeof payload.title === 'string' ? payload.title : post.title;

	try {
		const result = await runSpellcheck(bodyMd, { title });
		const dictionary = createDictionary(await listSpellingWords());
		const persisted = await replaceOpenSpellcheckComments(
			postId,
			result.issues
				.filter((issue) => !isKnownWord(dictionary, issue.quote))
				.map((issue) => ({
					quote: issue.quote,
					body: issue.explanation,
					category: issue.category,
					suggestion: issue.suggestion,
					author_name: AI_SPELLCHECK_AUTHOR_NAME,
					author_handle: AI_SPELLCHECK_AUTHOR_HANDLE
				}))
		);

		collabHub.notifyCommentsChanged(postId, persisted.comments);

		return json({
			issuesCount: persisted.created.length,
			removedCount: persisted.removedCount,
			model: result.model,
			comments: persisted.comments
		});
	} catch (err) {
		if (err instanceof SpellcheckError) {
			throw error(err.status, err.message);
		}
		throw error(500, 'KI-Prüfung konnte nicht durchgeführt werden.');
	}
};
