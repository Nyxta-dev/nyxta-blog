import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../routes/api/posts/[id]/metadata-suggestions/+server';
import { createPost, getPostById, updatePost } from './db';
import { MAX_TEXT_CHARS } from './metadataAssistant';

let tmpDir = '';
let handle = 0;
const fetchMock = vi.fn<typeof fetch>();
const answerWith = (content: unknown) =>
	fetchMock.mockImplementation(async () =>
		Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] })
	);
const sent = () => JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
const pick = (wert: string) => ({ wert, grund: 'Passt.' });

beforeAll(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-metadata-'));
});
afterAll(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
beforeEach(() => {
	vi.stubEnv('LOCAL_DATA_PATH', path.join(tmpDir, `store-${++handle}.json`));
	vi.stubEnv('DATABASE_URL', '');
	vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
	vi.stubGlobal('fetch', fetchMock.mockReset());
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const newPost = (over: Record<string, unknown> = {}) =>
	createPost({
		title: 'Neuer Entwurf',
		excerpt: '',
		body_md: 'Ein SIEM sammelt Protokolle.',
		topic: 'SOC',
		tags: ['SIEM'],
		status: 'draft',
		author_name: 'Tom Test',
		author_handle: 'tom',
		...over
	});

async function ask(id: number, body: unknown = {}, signedIn = true) {
	const request = new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) });
	const session = signedIn ? { author_name: 'Tom', author_handle: `tom-${handle}` } : null;
	const event = { params: { id: String(id) }, request, locals: { session } };
	const res = await Promise.resolve(POST(event as never)).catch((err) => err);
	return { status: res.status as number, body: res.body?.message ? res.body : await res.json() };
}

describe('metadata suggestions', () => {
	it('returns what follows the rules and changes nothing', async () => {
		await newPost({ title: 'Anderer', tags: ['Zero Trust'], slug: 'anderer-beitrag' });
		const post = await newPost();
		answerWith({
			slug: pick('SIEM Grundlagen'),
			thema: pick('detection engineering'),
			tags: [pick('zero-trust'), pick('siem'), pick('Logging'), pick('a, b'), pick('Neu 2'), pick('Neu 3')]
		});
		const { status, body } = await ask(post.id);
		expect(status).toBe(200);
		expect(body.slug.value).toBe('siem-grundlagen');
		expect(body.topic.value).toBe('Detection Engineering');
		expect(body.tags.map((t: { value: string; isNew: boolean }) => [t.value, t.isNew])).toEqual([
			['Zero Trust', false],
			['Logging', true],
			['Neu 2', true]
		]);
		expect(await getPostById(post.id)).toEqual(post);
	});

	it('drops slugs that break the rules or are taken, and unknown topics', async () => {
		await newPost({ title: 'Anderer', slug: 'schon-vergeben' });
		const post = await newPost();
		for (const slug of ['was-ist-ein-siem', 'schon-vergeben', 'neuer-entwurf-7', post.slug, '!!']) {
			answerWith({ slug: pick(slug), thema: pick('Kochen'), tags: 'keine Liste' });
			expect((await ask(post.id)).body, slug).toEqual({ slug: null, topic: null, tags: [] });
		}
	});

	it('never suggests a slug once the post has been public', async () => {
		const post = await newPost({ status: 'published', slug: 'altes-siem' });
		answerWith({ slug: pick('neues-siem'), thema: null, tags: [] });
		expect((await ask(post.id)).body.slug).toBeNull();
		expect(sent().messages[1].content).toContain('"slug_aenderbar":false');
		await updatePost(post.id, { status: 'draft' });
		expect((await ask(post.id)).body.slug).toBeNull();
	});

	it('limits what is sent and leaves out code blocks', async () => {
		const post = await newPost();
		answerWith({ slug: null, thema: null, tags: [] });
		await ask(post.id, { body_md: `${'Wort '.repeat(9000)}\n\n\`\`\`\ngeheim=1\n\`\`\`` });
		const data = JSON.parse(sent().messages[1].content);
		expect(data.text.length).toBe(MAX_TEXT_CHARS);
		await ask(post.id, { body_md: 'Text\n\n```\ngeheim=1\n```' });
		expect(String(fetchMock.mock.calls[1][1]?.body)).not.toContain('geheim');
	});

	it('refuses without login, text or key, and hides provider errors', async () => {
		const post = await newPost();
		expect((await ask(post.id, {}, false)).status).toBe(401);
		expect((await ask(999)).status).toBe(404);
		expect((await ask(post.id, null)).status).toBe(400);
		expect((await ask(post.id, { body_md: ' ' })).status).toBe(400);
		vi.stubEnv('OPENROUTER_API_KEY', '');
		expect((await ask(post.id)).status).toBe(503);
		expect(fetchMock).not.toHaveBeenCalled();
		vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
		fetchMock.mockResolvedValue(Response.json({ error: { message: 'intern' } }, { status: 500 }));
		const failed = await ask(post.id);
		expect(failed.status).toBe(502);
		expect(failed.body.message).toBe('Claude konnte nicht antworten.');
	});
});
