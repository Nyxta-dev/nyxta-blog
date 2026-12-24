import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getEditablePostFields } from '#lib/contentModel';
import { claimRequest, getClaudeConfig, releaseRequest } from '#lib/server/commentAssistant';
import { getPostById } from '#lib/server/db';
import { suggestGlossaryTerms } from '#lib/server/glossaryAssistant';
import {
	MAX_SPELLCHECK_INPUT_CHARS,
	prepareMarkdownForSpellcheck,
	SpellcheckError
} from '#lib/server/spellcheck';
import { listGlossary } from '#lib/server/taxonomy';

const MAX_TITLE_CHARS = 1000;

/** Finds terms missing in the glossary in the text as it stands in the editor. Saves nothing. */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.session) error(401, 'Nicht angemeldet.');
	const config = getClaudeConfig();
	if (!config) error(503, 'Claude ist nicht eingerichtet (OPENROUTER_API_KEY fehlt).');

	const post = /^\d{1,9}$/.test(params.id) ? await getPostById(Number(params.id)) : null;
	if (!post) error(404, 'Beitrag nicht gefunden.');

	const payload = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!payload || typeof payload !== 'object') error(400, 'Ungültige Anfrage.');
	const saved = getEditablePostFields(post);
	const bodyMd = typeof payload.body_md === 'string' ? payload.body_md : saved.body_md;
	const title = typeof payload.title === 'string' ? payload.title : saved.title;
	if (bodyMd.length > MAX_SPELLCHECK_INPUT_CHARS) {
		error(400, `Der Beitrag ist zu lang (höchstens ${MAX_SPELLCHECK_INPUT_CHARS} Zeichen).`);
	}
	if (!prepareMarkdownForSpellcheck(bodyMd).hasCheckableText) {
		error(400, 'Der Beitrag enthält noch keinen Text.');
	}

	const claim = `glossary:${post.id}`;
	const refused = claimRequest(claim, locals.session.author_handle);
	if (refused) error(refused.status, refused.message);
	try {
		return json({
			terms: await suggestGlossaryTerms(config, {
				title: title.slice(0, MAX_TITLE_CHARS),
				bodyMd,
				glossary: await listGlossary()
			})
		});
	} catch (err) {
		console.warn('Fachbegriffe finden:', err instanceof Error ? err.message : err);
		const late = err instanceof SpellcheckError && err.status === 504;
		error(
			502,
			late
				? 'Claude hat nicht rechtzeitig geantwortet. Bitte später erneut versuchen.'
				: 'Claude konnte nicht antworten. Bitte später erneut versuchen.'
		);
	} finally {
		releaseRequest(claim);
	}
};
