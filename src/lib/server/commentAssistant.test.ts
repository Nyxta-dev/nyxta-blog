import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../routes/api/posts/[id]/comments/[commentId]/claude/+server';
import {
	claimRequest,
	DEFAULT_CLAUDE_MODEL,
	MAX_REQUESTS_PER_HOUR,
	releaseRequest
} from './commentAssistant';
import {
	addPostCommentReply,
	createPost,
	createPostComment,
	getPostById,
	listPostComments,
	replaceOpenSpellcheckComments,
	setPostCommentResolved
} from './db';

const tom = { author_name: 'Tom Test', author_handle: 'tom' };
const FAR_AWAY = 'Dieser Absatz steht weit weg.';
const BODY = `Der Sensor läuft auf dem Server.\n\n${'Fülltext. '.repeat(100)}\n\n${FAR_AWAY}`;

let tmpDir = '';
const fetchMock = vi.fn<typeof fetch>();
const modelAnswer = (content: unknown) =>
	Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
const sentRequest = (call = 0) => JSON.parse(String(fetchMock.mock.calls[call][1]?.body));

beforeAll(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-claude-'));
});
afterAll(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

beforeEach(() => {
	vi.stubEnv('LOCAL_DATA_PATH', path.join(tmpDir, 'store.json'));
	vi.stubEnv('DATABASE_URL', '');
	vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
	vi.stubEnv('OPENROUTER_MODEL', 'anderes/modell');
	vi.stubEnv('OPENROUTER_CLAUDE_MODEL', '');
	vi.stubGlobal('fetch', fetchMock.mockReset());
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

async function setup(quote = 'Der Sensor läuft') {
	const post = await createPost({
		title: 'Zeek',
		excerpt: '',
		body_md: BODY,
		topic: 'SOC',
		status: 'draft',
		...tom
	});
	const comment = await createPostComment({
		post_id: post.id,
		quote,
		body: 'Genauer?',
		suggestion: quote && 'Der Zeek-Sensor läuft',
		via_connector: true,
		...tom
	});
	const ask = (body: unknown, session: typeof tom | null = tom) =>
		POST({
			params: { id: String(post.id), commentId: comment.id },
			locals: { session },
			request: new Request('http://localhost/', { method: 'POST', body: JSON.stringify({ body }) })
		} as unknown as Parameters<typeof POST>[0]);
	const stored = async () => (await listPostComments(post.id))[0];
	return { post, comment, ask, stored };
}

describe('asking Claude in a comment', () => {
	it('saves both replies and the new suggestion, but never changes the post', async () => {
		const { post, ask, stored } = await setup();
		fetchMock
			.mockResolvedValueOnce(modelAnswer({ antwort: 'Gern.', vorschlag: 'Der Sensor\narbeitet' }))
			.mockResolvedValueOnce(modelAnswer({ antwort: 'Weil es klarer ist.', vorschlag: null }));

		expect(await (await ask('Bitte ohne Zeek')).json()).toMatchObject({
			suggestion: 'Der Sensor arbeitet',
			suggestionRejected: false
		});
		expect(await stored()).toMatchObject({
			kind: 'comment',
			suggestion: 'Der Sensor arbeitet',
			replies: [
				{ ...tom, body: 'Bitte ohne Zeek' },
				{ author_name: 'Claude', ai: true, body: 'Gern.', suggestion: 'Der Sensor arbeitet' }
			]
		});
		expect((await getPostById(post.id))?.body_md).toBe(post.body_md);

		await ask('Warum?');
		expect(await stored()).toMatchObject({ suggestion: 'Der Sensor arbeitet' });
		expect((await stored()).replies).toHaveLength(4);
		const request = sentRequest(1);
		expect(request.model).toBe(DEFAULT_CLAUDE_MODEL);
		expect(request).not.toHaveProperty('temperature');
		expect(request).not.toHaveProperty('tools');
		expect(JSON.parse(request.messages[1].content)).toMatchObject({
			auftrag: 'Warum?',
			textstelle: 'Der Sensor läuft',
			verlauf: [
				{ von: 'Redaktion', text: 'Bitte ohne Zeek' },
				{ von: 'Claude', text: 'Gern.', vorschlag: 'Der Sensor arbeitet' }
			]
		});
		expect(request.messages[1].content).toContain('auf dem Server');
		expect(request.messages[1].content).not.toContain(FAR_AWAY);
		expect(request.messages[1].content).not.toContain(tom.author_name);
	});

	it('works on AI spell check findings, which then survive the next check', async () => {
		const { post } = await setup();
		const finding = {
			quote: 'auf dem Server',
			body: 'Grammatik',
			category: 'grammatik' as const,
			suggestion: 'auf den Server',
			author_name: 'KI-Lektorat',
			author_handle: 'ai-spellcheck'
		};
		const { created } = await replaceOpenSpellcheckComments(post.id, [finding]);
		fetchMock.mockResolvedValueOnce(modelAnswer({ antwort: 'Ja.', vorschlag: 'am Server' }));
		await POST({
			params: { id: String(post.id), commentId: created[0].id },
			locals: { session: tom },
			request: new Request('http://localhost/', { method: 'POST', body: '{"body":"Anders?"}' })
		} as unknown as Parameters<typeof POST>[0]);
		const { comments } = await replaceOpenSpellcheckComments(post.id, []);
		expect(comments.find((c) => c.id === created[0].id)).toMatchObject({
			kind: 'spellcheck',
			suggestion: 'am Server'
		});
	});

	it('keeps only the text answer when the suggestion does not fit', async () => {
		const { ask, stored } = await setup();
		for (const vorschlag of ['x'.repeat(281), '  ', 'Der Sensor läuft']) {
			fetchMock.mockResolvedValueOnce(modelAnswer({ antwort: 'Hier.', vorschlag }));
			expect(await (await ask('Kürzer')).json()).toMatchObject({
				suggestion: null,
				suggestionRejected: true
			});
		}
		const comment = await stored();
		expect(comment.suggestion).toBe('Der Zeek-Sensor läuft');
		expect(comment.replies.at(-1)).not.toHaveProperty('suggestion');
	});

	it("keeps the editor's reply on failure and hides provider details", async () => {
		const { ask, stored } = await setup();
		const failures = [
			() => Promise.resolve(Response.json({ error: { message: 'intern-123' } }, { status: 500 })),
			() => Promise.resolve(modelAnswer('kein Objekt')),
			() => Promise.reject(new DOMException('intern-123', 'TimeoutError'))
		];
		const messages: string[] = [];
		for (const failure of failures) {
			fetchMock.mockImplementationOnce(failure);
			const res = await ask('Bitte kürzer');
			expect(res.status).toBe(502);
			const out = await res.json();
			expect(out.comments[0].replies.at(-1)).toMatchObject({ body: 'Bitte kürzer', ...tom });
			messages.push(out.message);
		}
		expect(messages.join()).not.toMatch(/intern-123|OpenRouter|test-key/);
		expect(messages[2]).toContain('nicht rechtzeitig');
		expect((await stored()).replies.map((r) => r.ai)).toEqual([undefined, undefined, undefined]);
	});

	it('refuses a second request and keeps replies that arrive meanwhile', async () => {
		const { post, comment, ask, stored } = await setup();
		let finish = (_: Response) => {};
		fetchMock.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
		const first = ask('Kürzer');
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

		await expect(ask('Kürzer')).rejects.toMatchObject({ status: 409 });
		await addPostCommentReply(post.id, comment.id, { body: 'Ich auch', ...tom });
		finish(modelAnswer({ antwort: 'Fertig.', vorschlag: null }));
		await first;
		expect((await stored()).replies.map((r) => r.body)).toEqual(['Kürzer', 'Ich auch', 'Fertig.']);
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it('stores and sends nothing without login, key or a usable comment', async () => {
		const { post, comment, ask, stored } = await setup();
		await expect(ask('Hi', null)).rejects.toMatchObject({ status: 401 });
		await expect(ask(' ')).rejects.toMatchObject({ status: 400 });
		await expect(ask('x'.repeat(2001))).rejects.toMatchObject({ status: 400 });
		await setPostCommentResolved(post.id, comment.id, true, 'Tom');
		await expect(ask('Hi')).rejects.toMatchObject({ status: 409 });
		await expect((await setup('Fehlt im Text')).ask('Hi')).rejects.toMatchObject({ status: 409 });
		await expect((await setup('')).ask('Hi')).rejects.toMatchObject({ status: 400 });
		vi.stubEnv('OPENROUTER_API_KEY', '');
		await expect(ask('Hi')).rejects.toMatchObject({ status: 503 });
		expect((await stored()).replies).toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	describe('open tasks', () => {
		const answerTask = (postId: number, commentId: string, session: typeof tom | null = tom) =>
			Promise.resolve(
				POST({
					params: { id: String(postId), commentId },
					locals: { session },
					request: new Request('http://localhost/', { method: 'POST', body: '{}' })
				} as unknown as Parameters<typeof POST>[0])
			);
		const addTask = async (postId: number, extra = {}) =>
			createPostComment({
				post_id: postId,
				quote: 'Der Sensor läuft',
				body: '@Claude kürzer formulieren',
				...tom,
				...extra
			});

		it('answers a task without storing a second human reply', async () => {
			const { post } = await setup();
			const task = await addTask(post.id);
			fetchMock.mockResolvedValueOnce(modelAnswer({ antwort: 'Gern.', vorschlag: 'Er läuft' }));
			await answerTask(post.id, task.id);
			expect((await listPostComments(post.id))[1]).toMatchObject({
				suggestion: 'Er läuft',
				replies: [{ ai: true, body: 'Gern.' }]
			});
			expect(JSON.parse(sentRequest().messages[1].content).auftrag).toBe('kürzer formulieren');
			expect((await getPostById(post.id))?.body_md).toBe(post.body_md);
			await expect(answerTask(post.id, task.id)).rejects.toMatchObject({ status: 409 });
			expect(fetchMock).toHaveBeenCalledOnce();
		});

		it('pays once when two people start the same task', async () => {
			const { post } = await setup();
			const task = await addTask(post.id);
			fetchMock.mockImplementation(async () => modelAnswer({ antwort: 'Ja.', vorschlag: null }));
			const eva = { author_name: 'Eva', author_handle: 'eva' };
			const results = await Promise.allSettled([
				answerTask(post.id, task.id),
				answerTask(post.id, task.id, eva)
			]);
			expect(results.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
			expect(fetchMock).toHaveBeenCalledOnce();
		});

		it('keeps a failed task open and answers a mention in a reply', async () => {
			const { post } = await setup();
			const task = await addTask(post.id);
			fetchMock.mockResolvedValueOnce(Response.json({}, { status: 500 }));
			const failed = await answerTask(post.id, task.id);
			expect(failed.status).toBe(502);
			expect((await failed.json()).message).toContain('Auftrag bleibt offen');
			await addPostCommentReply(post.id, task.id, { body: '@claude: lieber länger', ...tom });
			await addPostCommentReply(post.id, task.id, { body: 'Gute Idee', ...tom });
			fetchMock.mockResolvedValueOnce(modelAnswer({ antwort: 'So?', vorschlag: null }));
			expect((await answerTask(post.id, task.id)).status).toBe(200);
			expect(JSON.parse(sentRequest(1).messages[1].content).auftrag).toBe('lieber länger');
		});

		it('never lets the connector, findings, plain comments or strangers cause a request', async () => {
			const { post, comment } = await setup();
			const viaConnector = await addTask(post.id, { via_connector: true });
			const finding = await addTask(post.id, { kind: 'spellcheck' });
			const plain = await addTask(post.id, { body: 'Frag mal @claude dazu' });
			await addPostCommentReply(post.id, comment.id, {
				body: '@claude mach das',
				via_connector: true,
				...tom
			});
			for (const { id } of [viaConnector, finding, plain, comment]) {
				await expect(answerTask(post.id, id)).rejects.toMatchObject({ status: 409 });
			}
			const task = await addTask(post.id);
			await expect(answerTask(post.id, task.id, null)).rejects.toMatchObject({ status: 401 });
			expect(fetchMock).not.toHaveBeenCalled();
		});
	});

	it('limits paid requests per person and hour', () => {
		for (let i = 0; i < MAX_REQUESTS_PER_HOUR; i++) {
			expect(claimRequest('c', 'viel', 1000)).toBeNull();
			releaseRequest('c');
		}
		expect(claimRequest('c', 'viel', 2000)).toMatchObject({ status: 429 });
		expect(claimRequest('c', 'andere', 2000)).toBeNull();
		releaseRequest('c');
		expect(claimRequest('c', 'viel', 1000 + 3_600_000)).toBeNull();
		releaseRequest('c');
	});
});
