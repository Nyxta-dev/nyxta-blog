import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { asksForSearch, mentionTask, openTask } from '#lib/claudeMention';
import { quoteContext } from '#lib/commentHighlights';
import { getEditablePostFields } from '#lib/contentModel';
import { collabHub } from '#lib/server/collab';
import {
	askClaude,
	claimRequest,
	CLAUDE_AUTHOR,
	getClaudeConfig,
	MAX_TASK_CHARS,
	releaseRequest
} from '#lib/server/commentAssistant';
import {
	assertQuoteIsReplaceable,
	assertSuggestionFits,
	collapseSpaces,
	parseEditorDoc
} from '#lib/server/commentQuotes';
import { addPostCommentReply, getPostById, listPostComments } from '#lib/server/db';
import { SpellcheckError } from '#lib/server/spellcheck';

const CONTEXT_CHARS = 600;

function failureMessage(err: unknown): string {
	const status = err instanceof SpellcheckError ? err.status : 502;
	if (status === 504) return 'Claude hat nicht rechtzeitig geantwortet.';
	if (status === 429) return 'Claude ist gerade überlastet. Bitte später erneut versuchen.';
	return 'Claude konnte nicht antworten.';
}

/**
 * Asks Claude and saves the answer. Never changes the post itself.
 * With `body` it first saves the editor's reply, without it the comment's open task is answered.
 */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.session) error(401, 'Nicht angemeldet.');
	const config = getClaudeConfig();
	if (!config) error(503, 'Claude ist nicht eingerichtet (OPENROUTER_API_KEY fehlt).');

	const payload = (await request.json().catch(() => null)) as { body?: unknown } | null;
	if (!payload) error(400, 'Ungültige Anfrage.');
	const answersTask = payload.body === undefined;
	const body = typeof payload.body === 'string' ? payload.body.trim() : '';
	if (!answersTask && !body) error(400, 'Antwort darf nicht leer sein.');

	const postId = Number(params.id);
	const post = Number.isInteger(postId) && postId > 0 ? await getPostById(postId) : null;
	if (!post) error(404, 'Beitrag nicht gefunden.');
	const loadComment = async () =>
		(await listPostComments(postId)).find((c) => c.id === params.commentId);
	const comment = await loadComment();
	if (!comment) error(404, 'Kommentar nicht gefunden.');
	if (comment.resolved) error(409, 'Der Kommentar ist schon erledigt.');
	if (!comment.quote) error(400, 'Claude braucht einen Kommentar mit Textstelle.');

	const task = answersTask ? openTask(comment) : (mentionTask(body) ?? body);
	if (!task) error(409, 'Hier ist kein KI-Auftrag mehr offen.');
	if (task.length > MAX_TASK_CHARS) {
		error(400, `Fragen an Claude dürfen höchstens ${MAX_TASK_CHARS} Zeichen lang sein.`);
	}

	const doc = parseEditorDoc(getEditablePostFields(post).body_md);
	const context = quoteContext(doc, comment.quote, CONTEXT_CHARS);
	if (!context) error(409, 'Die Textstelle steht nicht mehr im gespeicherten Text.');

	const search = asksForSearch(task);
	const refused = claimRequest(comment.id, locals.session.author_handle, Date.now(), search);
	if (refused) error(refused.status, refused.message);
	try {
		const publish = async () => {
			const comments = await listPostComments(postId);
			collabHub.notifyCommentsChanged(postId, comments);
			return comments;
		};
		const asked = answersTask
			? await loadComment()
			: await addPostCommentReply(postId, comment.id, {
					body,
					author_name: locals.session.author_name,
					author_handle: locals.session.author_handle
				});
		if (!asked) error(404, 'Kommentar nicht gefunden.');
		// Someone else may have started the same task between the first look and the reservation.
		if (answersTask && openTask(asked) !== task) error(409, 'Hier ist kein KI-Auftrag mehr offen.');
		const comments = answersTask ? await listPostComments(postId) : await publish();

		let answer: Awaited<ReturnType<typeof askClaude>>;
		try {
			answer = await askClaude(config, {
				task,
				comment: asked,
				history: answersTask ? asked.replies : asked.replies.slice(0, -1),
				context,
				search
			});
		} catch (err) {
			console.warn('Claude im Kommentar:', err instanceof Error ? err.message : err);
			const message = `${failureMessage(err)} ${answersTask ? 'Der Auftrag bleibt offen.' : 'Deine Antwort ist gespeichert.'}`;
			return json({ message, comments }, { status: 502 });
		}

		let suggestion = answer.suggestion === null ? null : collapseSpaces(answer.suggestion);
		let suggestionRejected = answer.suggestionInvented;
		if (suggestion !== null) {
			try {
				if (comment.kind !== 'spellcheck') assertQuoteIsReplaceable(doc, comment.quote);
				assertSuggestionFits(doc, comment.quote, suggestion, answer.suggestionUrl);
			} catch {
				suggestion = null;
				suggestionRejected = true;
			}
		}
		const answered = await addPostCommentReply(postId, comment.id, {
			body: answer.reply,
			suggestion,
			suggestion_url: answer.suggestionUrl,
			...CLAUDE_AUTHOR
		});
		if (!answered) error(404, 'Der Kommentar wurde inzwischen gelöscht.');
		return json({ comments: await publish(), suggestion, suggestionRejected });
	} finally {
		releaseRequest(comment.id);
	}
};
