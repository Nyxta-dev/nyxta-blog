import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST } from '../../routes/api/posts/[id]/comments/+server';
import { PATCH } from '../../routes/api/posts/[id]/comments/[commentId]/+server';
import { createPost, getPostById, listPostComments, setPostCommentResolved } from './db';

const tom = { author_name: 'Tom Test', author_handle: 'tom' };
const eva = { author_name: 'Eva Muster', author_handle: 'eva' };
let tmpDir = '';

beforeAll(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-suggestions-'));
	vi.stubEnv('LOCAL_DATA_PATH', path.join(tmpDir, 'store.json'));
	vi.stubEnv('DATABASE_URL', '');
});
afterAll(() => {
	vi.unstubAllEnvs();
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function setup() {
	const post = await createPost({
		title: 'Zeek',
		excerpt: '',
		body_md:
			'Der Sensor läuft auf dem Server.\n\nEin Test und noch ein Test.\n\nWeiter meldet der Sensor.',
		topic: 'SOC',
		status: 'draft',
		...tom
	});
	const event = (body: unknown, session: typeof tom | null, commentId = '') => ({
		params: { id: String(post.id), commentId },
		locals: { session },
		request: new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) })
	});
	const refused = (err: { status: number; body: { message: string } }) =>
		`${err.status} ${err.body.message}`;
	return {
		post,
		add: (body: unknown, session: typeof tom | null = tom) =>
			Promise.resolve(
				POST(event(body, session) as unknown as Parameters<typeof POST>[0])
			).catch(refused),
		reply: (commentId: string, body: object, session: typeof tom | null = eva) =>
			Promise.resolve(
				PATCH(
					event({ action: 'reply', ...body }, session, commentId) as unknown as Parameters<
						typeof PATCH
					>[0]
				)
			).catch(refused),
		stored: () => listPostComments(post.id)
	};
}

describe('suggestions in comments and replies', () => {
	it('stores a suggestion without a reason and never changes the post', async () => {
		const { post, add, stored } = await setup();
		await add({ quote: 'Der Sensor läuft', body: '', suggestion: ' Der Sensor\n<b>arbeitet</b> ' });
		await add({ quote: 'Der Sensor läuft', body: 'Nur eine Frage' });
		expect(await stored()).toMatchObject([
			{ ...tom, kind: 'comment', body: '', suggestion: 'Der Sensor <b>arbeitet</b>' },
			{ body: 'Nur eine Frage', suggestion: null }
		]);
		expect((await getPostById(post.id))?.body_md).toBe(post.body_md);
	});

	it('lets replies replace the suggestion and keeps the earlier ones', async () => {
		const { add, reply, stored } = await setup();
		await add({ quote: 'Der Sensor läuft', body: 'Klarer', suggestion: 'Der Sensor arbeitet' });
		const [{ id }] = await stored();
		await reply(id, { body: 'Gute Idee' });
		await reply(id, { body: '', suggestion: 'Der Sensor lauscht' });
		await reply(id, { body: 'Oder', suggestion: 'Der Sensor horcht' }, tom);
		const [comment] = await stored();
		expect(comment.suggestion).toBe('Der Sensor horcht');
		expect(comment.replies).toMatchObject([
			{ body: 'Gute Idee' },
			{ ...eva, body: '', suggestion: 'Der Sensor lauscht', replaced_suggestion: 'Der Sensor arbeitet' },
			{ body: 'Oder', suggestion: 'Der Sensor horcht', replaced_suggestion: 'Der Sensor lauscht' }
		]);
		expect(comment.replies[0]).not.toHaveProperty('replaced_suggestion');
	});

	it('explains refused suggestions and stores nothing', async () => {
		const { add, reply, stored } = await setup();
		const suggest = (quote: string, suggestion: string) => add({ quote, body: 'x', suggestion });
		expect(await suggest('', 'Neu')).toMatch(/^400 .*braucht ein Zitat/);
		expect(await suggest('Der Sensor', ' ')).toMatch(/^400 .*leer/);
		expect(await suggest('Der Sensor', 'Der  Sensor')).toMatch(/^400 .*gleich/);
		expect(await suggest('Der Sensor', 'x'.repeat(281))).toMatch(/^400 .*zu lang/);
		expect(await suggest('Test', 'Versuch')).toMatch(/^400 .*2-mal/);
		expect(await suggest('der server', 'Neu')).toMatch(/^400 .*kommt im Beitrag nicht vor/);
		expect(await suggest('dem server', 'Neu')).toMatch(/^400 .*Groß- und Kleinschreibung/);
		expect(await suggest('Gibt es nicht', 'Neu')).toMatch(/^400 .*kommt im Beitrag nicht vor/);
		expect(await suggest('Server. Ein Test und', 'Neu')).toMatch(/^400 .*mehrere Absätze/);
		expect(await add({ quote: 'Der Sensor', body: ' ' })).toMatch(/^400 .*nicht leer/);
		expect(await add({ quote: 'Der Sensor', body: 'x', suggestion: 'Neu' }, null)).toMatch(/^401/);
		expect(await stored()).toEqual([]);

		await suggest('Der Sensor', 'Der Fühler');
		await add({ quote: '', body: 'Zum ganzen Beitrag' });
		const [{ id }, general] = await stored();
		expect(await reply(id, { body: 'x', suggestion: 'Neu' }, null)).toMatch(/^401/);
		expect(await reply(general.id, { body: 'x', suggestion: 'Neu' })).toMatch(/^400 .*Zitat/);
		expect(await reply('abcdef0123456789', { suggestion: 'Neu' })).toMatch(/nicht gefunden/);
		await add({ quote: 'Test', body: 'Welcher?' });
		const repeated = (await stored())[2];
		expect(await reply(repeated.id, { suggestion: 'Neu' })).toMatch(/^400 .*mehrmals.*neuen Kommentar/);
		await setPostCommentResolved(general.post_id, id, true, 'Tom Test');
		expect(await reply(id, { body: 'x', suggestion: 'Neu' })).toMatch(/^400 .*erledigt/);
		expect((await stored()).flatMap((c) => c.replies)).toEqual([]);
	});
});
