import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	addPostCommentReply,
	deletePostComment,
	getPostById,
	listPostComments,
	setPostCommentResolved
} from '#lib/server/db';
import { collabHub } from '#lib/server/collab';
import { checkReplySuggestion } from '#lib/server/commentQuotes';

const COMMENT_ID_RE = /^[a-f0-9]{8,40}$/i;

function parseIds(rawPostId: string, rawCommentId: string): { postId: number; commentId: string } {
	const postId = Number(rawPostId);
	if (!Number.isInteger(postId) || postId <= 0) {
		throw error(400, 'Ungültige Beitrags-ID.');
	}
	if (!COMMENT_ID_RE.test(rawCommentId)) {
		throw error(400, 'Ungültige Kommentar-ID.');
	}
	return { postId, commentId: rawCommentId };
}

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.session) throw error(401, 'Nicht angemeldet.');
	const { postId, commentId } = parseIds(params.id, params.commentId);
	const post = await getPostById(postId);
	if (!post) throw error(404, 'Beitrag nicht gefunden.');

	let payload: { action?: unknown; body?: unknown; suggestion?: unknown };
	try {
		payload = (await request.json()) as typeof payload;
	} catch {
		throw error(400, 'Ungültige Anfrage.');
	}

	const action = payload.action;
	let updated = null;

	if (action === 'reply') {
		let suggestion: string | null = null;
		if (typeof payload.suggestion === 'string') {
			try {
				({ suggestion } = await checkReplySuggestion(post, commentId, payload.suggestion));
			} catch (err) {
				throw error(400, err instanceof Error ? err.message : 'Ungültiger Vorschlag.');
			}
		}
		const body = typeof payload.body === 'string' ? payload.body.trim() : '';
		if (!body && !suggestion) {
			throw error(400, 'Antwort darf nicht leer sein.');
		}
		updated = await addPostCommentReply(postId, commentId, {
			body,
			suggestion,
			author_name: locals.session.author_name,
			author_handle: locals.session.author_handle
		});
	} else if (action === 'resolve') {
		updated = await setPostCommentResolved(postId, commentId, true, locals.session.author_name);
	} else if (action === 'reopen') {
		updated = await setPostCommentResolved(postId, commentId, false, locals.session.author_name);
	} else {
		throw error(400, 'Unbekannte Kommentar-Aktion.');
	}

	if (!updated) throw error(404, 'Kommentar nicht gefunden.');

	const comments = await listPostComments(postId);
	collabHub.notifyCommentsChanged(postId, comments);

	return json({ comment: updated, comments });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.session) throw error(401, 'Nicht angemeldet.');
	const { postId, commentId } = parseIds(params.id, params.commentId);
	const post = await getPostById(postId);
	if (!post) throw error(404, 'Beitrag nicht gefunden.');

	const deleted = await deletePostComment(postId, commentId);
	if (!deleted) throw error(404, 'Kommentar nicht gefunden.');

	const comments = await listPostComments(postId);
	collabHub.notifyCommentsChanged(postId, comments);

	return json({ deleted: true, comments });
};
