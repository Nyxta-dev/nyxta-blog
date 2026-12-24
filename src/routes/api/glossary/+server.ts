import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { getEditablePostFields } from '#lib/contentModel';
import {
	MAX_ALIASES,
	MAX_SHORT_CHARS,
	MAX_TERM_CHARS,
	type ExistingGlossaryEntry
} from '#lib/glossaryDrafts';
import type { Post } from '#lib/server/db';
import { getGitSyncStatus } from '#lib/server/gitSync';
import {
	createGlossaryTerm,
	findTakenTerm,
	glossaryTermSchema,
	listGlossary,
	TaxonomyError
} from '#lib/server/taxonomy';

const formSchema = glossaryTermSchema
	.pick({ title: true, short: true, aliases: true, en_term: true })
	.extend({ topic: z.string().trim().min(1).max(200) });

const FIELD_PROBLEMS: Record<string, string> = {
	title: `Der Begriff fehlt oder ist länger als ${MAX_TERM_CHARS} Zeichen.`,
	short: `Die Kurzdefinition fehlt oder ist länger als ${MAX_SHORT_CHARS} Zeichen.`,
	topic: 'Bitte ein Thema wählen.',
	aliases: `Höchstens ${MAX_ALIASES} Synonyme mit je ${MAX_TERM_CHARS} Zeichen sind möglich.`,
	en_term: `Der englische Begriff ist länger als ${MAX_TERM_CHARS} Zeichen.`
};

function summarize({ term, post }: { term: string; post: Post }): ExistingGlossaryEntry {
	const { title, meta } = getEditablePostFields(post);
	return { term, id: post.id, title, short: meta.short ?? '', status: post.status };
}

/** Looks up whether a term is already in the glossary, also as a synonym, English name or draft. */
export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const term = url.searchParams.get('term')?.trim() ?? '';
	if (!term || term.length > MAX_TERM_CHARS) error(400, FIELD_PROBLEMS.title);
	const taken = findTakenTerm([term], await listGlossary());
	return json({ existing: taken ? summarize(taken) : null });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const input = formSchema.safeParse(await request.json().catch(() => null));
	if (!input.success) {
		error(400, FIELD_PROBLEMS[String(input.error.issues[0].path[0])] ?? 'Ungültige Anfrage.');
	}
	try {
		const { post, gitSync } = await createGlossaryTerm(input.data, locals.session);
		return json({ post, gitSync, gitSyncStatus: getGitSyncStatus() }, { status: 201 });
	} catch (err) {
		if (!(err instanceof TaxonomyError)) throw err;
		return json(
			{ message: err.message, ...(err.taken ? { existing: summarize(err.taken) } : {}) },
			{ status: err.taken ? 409 : 400 }
		);
	}
};
