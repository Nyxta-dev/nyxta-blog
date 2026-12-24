import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	createGlossaryDraft,
	findExistingEntry,
	MAX_ALIASES,
	MAX_SHORT_CHARS,
	MAX_TERM_CHARS,
	type GlossaryDraftForm
} from '#lib/glossaryDrafts';
import { GET, POST } from '../../routes/api/glossary/+server';
import { createPost, getPostById, listAllPosts, savePostDraftRevision, type PostInput } from './db';
import { createGlossaryTerm, TaxonomyError } from './taxonomy';

const tom = { author_name: 'Tom', author_handle: 'tom' };
const form: GlossaryDraftForm = {
	title: 'Alarmmüdigkeit',
	short: 'Abstumpfen durch zu viele Alarme.',
	topic: 'SOC',
	aliases: '',
	enTerm: ''
};

let tmpDir = '';
let run = 0;
let session: typeof tom | null = tom;

async function callApi(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	const request = new Request(new URL(String(input), 'http://localhost'), init);
	const event = { request, url: new URL(request.url), locals: { session } } as never;
	try {
		return await (request.method === 'GET' ? GET(event) : POST(event));
	} catch (err) {
		const { status, body } = err as { status?: number; body?: unknown };
		if (!status) throw err;
		return Response.json(body, { status });
	}
}

const post = (body: unknown) => callApi('/api/glossary', { method: 'POST', body: JSON.stringify(body) });

const entry = (over: Partial<PostInput> = {}) =>
	createPost({
		title: 'SIEM',
		type: 'glossar',
		excerpt: '',
		body_md: '',
		topic: 'SOC',
		status: 'published',
		meta: { short: 'Sammelt Protokolle.', aliases: ['Logplattform'], en_term: 'Event Management' },
		...tom,
		...over
	});

beforeAll(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-glossary-'));
});
afterAll(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
beforeEach(() => {
	vi.stubEnv('LOCAL_DATA_PATH', path.join(tmpDir, `store-${++run}.json`));
	vi.stubEnv('DATABASE_URL', '');
	vi.stubEnv('GIT_SYNC_REPO', '');
	vi.stubGlobal('fetch', vi.fn(callApi));
	session = tom;
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe('glossary drafts from the CMS', () => {
	it('creates a draft and leaves the open post alone', async () => {
		const open = await entry({ title: 'Beitrag', type: 'beitrag', body_md: 'Alarmmüdigkeit nervt.' });
		const result = await createGlossaryDraft({
			...form,
			title: ' Alarmmüdigkeit ',
			topic: 'soc',
			aliases: 'Alert-Müdigkeit, Alarmflut',
			enTerm: 'alert fatigue'
		});
		if (!('created' in result)) throw new Error(result.problem);
		const { post: created } = result.created;
		expect(created).toMatchObject({
			title: 'Alarmmüdigkeit',
			type: 'glossar',
			status: 'draft',
			topic: 'SOC',
			...tom,
			meta: {
				short: form.short,
				aliases: ['Alert-Müdigkeit', 'Alarmflut'],
				en_term: 'alert fatigue'
			}
		});
		expect((await listAllPosts()).map((p) => p.id)).toContain(created.id);
		expect(await getPostById(open.id)).toEqual(open);
	});

	it('never publishes, whatever is sent', async () => {
		const { title, short, topic } = form;
		const res = await post({ title, short, topic, status: 'published', type: 'beitrag', tags: ['x'] });
		expect(res.status).toBe(201);
		expect((await res.json()).post).toMatchObject({ status: 'draft', type: 'glossar', tags: [] });
	});

	it('shows the existing entry instead of creating a duplicate', async () => {
		const siem = await entry();
		const draft = await entry({ title: 'Zero Trust', status: 'draft', meta: { short: 'Nie vertrauen.' } });
		const before = (await listAllPosts()).length;
		for (const term of ['siem', 'LOGPLATTFORM', 'event management']) {
			const existing = { term, id: siem.id, title: 'SIEM', status: 'published' };
			expect(await findExistingEntry(term), term).toMatchObject(existing);
			expect(await createGlossaryDraft({ ...form, title: term }), term).toMatchObject({ existing });
		}
		expect(await findExistingEntry('zero trust')).toEqual({
			term: 'zero trust',
			id: draft.id,
			title: 'Zero Trust',
			short: 'Nie vertrauen.',
			status: 'draft'
		});
		expect(await createGlossaryDraft({ ...form, aliases: 'SIEM' })).toMatchObject({
			existing: { term: 'SIEM', id: siem.id }
		});
		expect(await listAllPosts()).toHaveLength(before);
		expect(await findExistingEntry('Alarmmüdigkeit')).toBeNull();
	});

	it('also knows names that only exist in an update draft', async () => {
		const siem = await entry();
		await savePostDraftRevision(siem.id, { title: 'SIEM-System', meta: siem.meta }, 'tom');
		for (const term of ['SIEM', 'SIEM-System']) {
			expect(await findExistingEntry(term), term).toMatchObject({ id: siem.id, title: 'SIEM-System' });
		}
	});

	it('uses the same checks as the MCP tool', async () => {
		const siem = await entry();
		const input = { title: 'siem', short: 'Kurz.', topic: 'SOC' };
		const err = await createGlossaryTerm(input, tom).catch((e) => e);
		expect(err).toBeInstanceOf(TaxonomyError);
		expect(err.message).toContain(`ID ${siem.id}`);
		const res = await post(input);
		expect(res.status).toBe(409);
		expect((await res.json()).message).toBe(err.message);
	});

	it('rejects incomplete or oversized input with a German message', async () => {
		const before = (await listAllPosts()).length;
		const cases: [Partial<GlossaryDraftForm>, string][] = [
			[{ title: ' ' }, 'Der Begriff'],
			[{ title: 'x'.repeat(MAX_TERM_CHARS + 1) }, 'Der Begriff'],
			[{ short: '' }, 'Die Kurzdefinition'],
			[{ short: 'x'.repeat(MAX_SHORT_CHARS + 1) }, 'Die Kurzdefinition'],
			[{ topic: '' }, 'Thema'],
			[{ topic: 'Kochen' }, 'gibt es nicht'],
			[{ aliases: 'alarmmüdigkeit' }, 'mehrfach'],
			[{ aliases: Array.from({ length: MAX_ALIASES + 1 }, (_, i) => `Wort ${i}`).join() }, 'Synonyme'],
			[{ enTerm: 'x'.repeat(MAX_TERM_CHARS + 1) }, 'englische Begriff']
		];
		for (const [over, message] of cases) {
			expect(await createGlossaryDraft({ ...form, ...over }), message).toEqual({
				problem: expect.stringContaining(message),
				existing: undefined
			});
		}
		for (const body of [null, 'text', []]) expect((await post(body)).status).toBe(400);
		expect((await callApi('/api/glossary')).status).toBe(400);
		expect(await listAllPosts()).toHaveLength(before);
	});

	it('needs a CMS session', async () => {
		session = null;
		expect((await callApi('/api/glossary?term=SIEM')).status).toBe(401);
		expect((await post(form)).status).toBe(401);
	});

	it('reports a lost connection', async () => {
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
		expect(await createGlossaryDraft(form)).toEqual({
			problem: expect.stringContaining('Verbindung unterbrochen')
		});
		expect(await findExistingEntry('SIEM')).toBeNull();
	});
});
