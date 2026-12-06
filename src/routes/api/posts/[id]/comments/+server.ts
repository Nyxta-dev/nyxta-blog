import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createPostComment, getPostById, listPostComments } from '#lib/server/db';
import { collabHub } from '#lib/server/collab';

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

	let payload: { quote?: unknown; body?: unknown };
	try {
		payload = (await request.json()) as { quote?: unknown; body?: unknown };
	} catch {
		throw error(400, 'Ungültige Anfrage.');
	}

	const body = typeof payload.body === 'string' ? payload.body.trim() : '';
	if (!body) {
		throw error(400, 'Kommentar darf nicht leer sein.');
	}
	const quote = typeof payload.quote === 'string' ? payload.quote : '';

	const comment = await createPostComment({
		post_id: postId,
		quote,
		body,
		author_name: locals.session.author_name,
		author_handle: locals.session.author_handle
	});
	const comments = await listPostComments(postId);
	collabHub.notifyCommentsChanged(postId, comments);

	return json({ comment, comments }, { status: 201 });
};
