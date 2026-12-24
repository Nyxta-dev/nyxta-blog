import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createPostComment, getPostById, listPostComments } from '#lib/server/db';
import { collabHub } from '#lib/server/collab';
import { checkSuggestion } from '#lib/server/commentQuotes';

function parsePostId(raw: string): number {
	const id = Number(raw);
	if (!Number.isInteger(id) || id <= 0) {
		throw error(400, 'Ungültige Beitrags-ID.');
	}
	return id;
}

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.session) throw error(401, 'Nicht angemeldet.');
	const postId = parsePostId(params.id);
	const post = await getPostById(postId);
	if (!post) throw error(404, 'Beitrag nicht gefunden.');

	const comments = await listPostComments(postId);
	return json({ comments });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.session) throw error(401, 'Nicht angemeldet.');
	const postId = parsePostId(params.id);
	const post = await getPostById(postId);
	if (!post) throw error(404, 'Beitrag nicht gefunden.');

	let payload: { quote?: unknown; body?: unknown; suggestion?: unknown };
	try {
		payload = (await request.json()) as typeof payload;
	} catch {
		throw error(400, 'Ungültige Anfrage.');
	}

	const quote = typeof payload.quote === 'string' ? payload.quote : '';
	let suggestion: string | null = null;
	if (typeof payload.suggestion === 'string') {
		try {
			({ suggestion } = checkSuggestion(post, quote, payload.suggestion));
		} catch (err) {
			throw error(400, err instanceof Error ? err.message : 'Ungültiger Vorschlag.');
		}
	}
	const body = typeof payload.body === 'string' ? payload.body.trim() : '';
	if (!body && !suggestion) {
		throw error(400, 'Kommentar darf nicht leer sein.');
	}

	const comment = await createPostComment({
		post_id: postId,
		quote,
		body,
		suggestion,
		author_name: locals.session.author_name,
		author_handle: locals.session.author_handle
	});
	const comments = await listPostComments(postId);
	collabHub.notifyCommentsChanged(postId, comments);

	return json({ comment, comments }, { status: 201 });
};
