import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as createToken } from '../../routes/api/tokens/+server';
import { DELETE as revokeToken } from '../../routes/api/tokens/[id]/+server';
import { fallback } from '../../routes/mcp/+server';
import { issueApiToken } from './auth';
import {
	createApiToken,
	createPost,
	createPostComment,
	deleteApiToken,
	getPostById,
	getSession,
	listApiTokens,
	listPostComments,
	replaceOpenSpellcheckComments,
	savePostDraftRevision,
	setPostCommentResolved,
	type Post
} from './db';

const tom = { author_name: 'Tom', author_handle: 'tom' };
const cedric = { author_name: 'Cedric', author_handle: 'cedric' };

let tmpDir = '';
let storePath = '';
let token = '';
const prevEnv = { path: process.env.LOCAL_DATA_PATH, db: process.env.DATABASE_URL };

beforeAll(async () => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-mcp-'));
	storePath = path.join(tmpDir, 'store.json');
	delete process.env.DATABASE_URL;
	process.env.LOCAL_DATA_PATH = storePath;
	token = (await issueApiToken(tom, 'Test')).token;
});

afterAll(() => {
	if (prevEnv.path === undefined) delete process.env.LOCAL_DATA_PATH;
	else process.env.LOCAL_DATA_PATH = prevEnv.path;
	if (prevEnv.db !== undefined) process.env.DATABASE_URL = prevEnv.db;
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function send(auth?: string, body: unknown = {}, url = 'http://localhost/mcp', method = 'POST') {
	const request = new Request(url, {
		method,
		headers: {
			'Content-Type': 'application/json',
			Accept: 'application/json, text/event-stream',
			...(auth ? { Authorization: auth } : {})
		},
		...(method === 'POST' ? { body: JSON.stringify(body) } : {})
	});
	return fallback({ request } as Parameters<typeof fallback>[0]);
}

async function callTool(name: string, args: Record<string, unknown>, bearer = token) {
	const res = await send(`Bearer ${bearer}`, {
		jsonrpc: '2.0',
		id: 1,
		method: 'tools/call',
		params: { name, arguments: args }
	});
	expect(res.status).toBe(200);
	const { result } = await res.json();
	const text = result.content[0].text as string;
	return result.isError ? { error: text } : { data: JSON.parse(text) };
}

function draft(body_md: string) {
	return createPost({
		title: 'Zeek im Einsatz',
		excerpt: '',
		body_md,
		topic: 'SOC',
		status: 'draft',
		...cedric
	});
}

describe('/mcp authentication', () => {
	it('answers 401 without a valid token in the Authorization header', async () => {
		for (const method of ['GET', 'POST', 'DELETE']) {
			expect((await send(undefined, {}, undefined, method)).status).toBe(401);
		}
		expect((await send('Bearer nyxta_falsch')).status).toBe(401);
		expect((await send(`Basic ${token}`)).status).toBe(401);
		expect((await send(undefined, {}, `http://localhost/mcp?token=${token}`)).status).toBe(401);
		expect((await send(`Bearer ${token}`, {}, undefined, 'GET')).status).toBe(405);
		expect((await send(`Bearer ${token}`, {}, undefined, 'DELETE')).status).toBe(405);
		const cookieReq = new Request('http://localhost/mcp', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Cookie: `nyxta_blog_session=${token}` },
			body: '{}'
		});
		expect((await fallback({ request: cookieReq } as Parameters<typeof fallback>[0])).status).toBe(401);
	});

	it('stores only a hash and never accepts the token as a CMS session', async () => {
		const [record] = await listApiTokens('tom');
		expect(fs.readFileSync(storePath, 'utf-8')).not.toContain(token);
		expect(await getSession(record.token_hash)).toBeNull();
	});

	it('rejects revoked and expired tokens; only the owner can revoke', async () => {
		const { token: other, record } = await issueApiToken(cedric, 'Laptop');
		await createPostComment({ post_id: 999, body: 'Tokens überstehen andere Schreibvorgänge', ...tom });
		expect((await send(`Bearer ${other}`, {}, undefined, 'GET')).status).toBe(405);
		expect(await deleteApiToken(record.id, 'tom')).toBe(false);
		expect(await deleteApiToken(record.id, 'cedric')).toBe(true);
		expect((await send(`Bearer ${other}`)).status).toBe(401);

		const { token: old, record: oldRecord } = await issueApiToken(cedric, 'Alt');
		await deleteApiToken(oldRecord.id, 'cedric');
		await createApiToken({ ...oldRecord, expires_at: new Date(Date.now() - 1000).toISOString() });
		expect((await send(`Bearer ${old}`)).status).toBe(401);
		expect(await listApiTokens('cedric')).toEqual([]);
	});
});

describe('/api/tokens', () => {
	const dora = { author_name: 'Dora', author_handle: 'dora' };
	const create = async (name: unknown, session: typeof dora | null = dora) =>
		createToken({
			locals: { session },
			request: new Request('http://localhost/api/tokens', {
				method: 'POST',
				body: JSON.stringify({ name })
			})
		} as unknown as Parameters<typeof createToken>[0]);

	it('requires a login and a name, shortens long names and limits tokens per person', async () => {
		await expect(create('Laptop', null)).rejects.toMatchObject({ status: 401 });
		await expect(create('  ')).rejects.toMatchObject({ status: 400 });
		expect((await (await create('x'.repeat(200))).json()).record.name).toHaveLength(80);
		for (let i = 0; i < 9; i++) await create(`Token ${i}`);
		await expect(create('Nummer elf')).rejects.toMatchObject({ status: 409 });
	});

	it("answers 404 for someone else's token", async () => {
		const [record] = await listApiTokens('tom');
		const revoke = revokeToken({
			locals: { session: dora },
			params: { id: record.id }
		} as unknown as Parameters<typeof revokeToken>[0]);
		await expect(revoke).rejects.toMatchObject({ status: 404 });
	});
});

describe('/mcp comment tools', () => {
	it('finds posts, comments, replies and resolves as the token owner', async () => {
		const post = await draft('Das **ISMS** wird jährlich auditiert.');
		const added = await callTool('add_comment', {
			post_id: post.id,
			quote: 'Das ISMS wird',
			body: 'Seit wann?'
		});
		expect(added.data).toMatchObject({ ...tom, via_connector: true, quote: 'Das ISMS wird' });

		const found = await callTool('find_posts', { query: 'zeek', status: 'draft' });
		expect(found.data).toEqual([expect.objectContaining({ id: post.id, open_comments: 1 })]);

		const ref = { post_id: post.id, comment_id: added.data.id };
		await callTool('reply_to_comment', { ...ref, body: 'Seit 2024.' });
		await callTool('set_comment_resolved', { ...ref, resolved: true });
		const [stored] = await listPostComments(post.id);
		expect(stored.replies[0]).toMatchObject({ ...tom, via_connector: true, body: 'Seit 2024.' });
		expect(stored).toMatchObject({ resolved: true, resolved_by: 'Tom' });
		expect((await callTool('list_comments', { post_id: post.id, only_open: true })).data).toEqual([]);
		expect(
			(await callTool('reply_to_comment', { post_id: 999999, comment_id: 'x', body: 'Hi' })).error
		).toContain('Beitrag 999999 nicht gefunden');
	});

	it('rejects quotes that are missing, too long or ambiguous', async () => {
		const long = 'wort '.repeat(80).trim();
		const post = await draft(`Der Sensor läuft. Der Sensor steht.\n\n${long}\n\n\`\`\`bash\nzeek -i eth0\n\`\`\``);
		const quote = async (q: string) =>
			(await callTool('add_comment', { post_id: post.id, quote: q, body: 'x' })).error;

		expect(await quote('Der Switch läuft')).toContain('kommt im Beitrag nicht vor');
		expect(await quote(long)).toContain('zu lang');
		expect(await quote('Der Sensor')).toContain('2-mal');
		expect(await listPostComments(post.id)).toEqual([]);
		expect(await quote('der sensor steht')).toBeUndefined();
		expect(await quote('zeek -i eth0')).toBeUndefined();
	});

	it('stores a suggestion without touching the text and keeps it a normal comment', async () => {
		const post = await draft('Das **ISMS** wird jährlich auditiert.\n\nZweiter Absatz.');
		const added = await callTool('add_comment', {
			post_id: post.id,
			quote: 'ISMS wird jährlich',
			body: 'Genauer',
			suggestion: ' ISMS wird\nalle zwölf Monate '
		});
		expect(added.data).toMatchObject({
			kind: 'comment',
			suggestion: 'ISMS wird alle zwölf Monate',
			via_connector: true
		});
		expect((await getPostById(post.id))?.body_md).toBe(post.body_md);
		await replaceOpenSpellcheckComments(post.id, []);
		expect(await listPostComments(post.id)).toHaveLength(1);
	});

	it('rejects suggestions that could not be applied as given', async () => {
		const post = await draft('Der Sensor läuft.  \nNeue Zeile.\n\nZweiter Absatz.');
		const suggest = async (suggestion: string, quote?: string) =>
			(await callTool('add_comment', { post_id: post.id, quote, body: 'x', suggestion })).error;

		expect(await suggest('Neu')).toContain('braucht ein Zitat');
		expect(await suggest('  ', 'Der Sensor')).toContain('leer');
		expect(await suggest('x'.repeat(281), 'Der Sensor')).toContain('281 Zeichen zu lang');
		expect(await suggest('Der  Sensor', 'Der Sensor')).toContain('gleich dem Zitat');
		expect(await suggest('Neu', 'Zeile. Zweiter')).toContain('mehrere Absätze');
		expect(await listPostComments(post.id)).toEqual([]);
		expect(await suggest('x'.repeat(280), 'Der Sensor')).toBeUndefined();
	});

	it('lets a reply replace the suggestion, with the same checks', async () => {
		const post = await draft('Der Sensor läuft.');
		const { data: comment } = await callTool('add_comment', {
			post_id: post.id,
			quote: 'Der Sensor',
			body: 'Genauer',
			suggestion: 'Der Zeek-Sensor'
		});
		const reply = (suggestion?: string) =>
			callTool('reply_to_comment', {
				post_id: post.id,
				comment_id: comment.id,
				body: 'Besser so',
				suggestion
			});
		expect((await reply('Der Sensor')).error).toContain('gleich dem Zitat');
		expect((await reply()).data.suggestion).toBe('Der Zeek-Sensor');
		expect((await reply('Der  Fühler')).data).toMatchObject({
			suggestion: 'Der Fühler',
			replies: [
				{ body: 'Besser so' },
				{ suggestion: 'Der Fühler', replaced_suggestion: 'Der Zeek-Sensor', via_connector: true }
			]
		});
		await setPostCommentResolved(post.id, comment.id, true, 'Tom');
		expect((await reply('Der Taster')).error).toContain('schon erledigt');
		expect((await getPostById(post.id))?.body_md).toBe(post.body_md);
	});

	it('stores links for a passage and replaces them with the next suggestion', async () => {
		const post = await draft('Die Lücke Log4Shell war kritisch.');
		const url = 'https://nvd.nist.gov/vuln/detail/CVE-2021-44228';
		const { data: comment } = await callTool('add_comment', {
			post_id: post.id,
			quote: 'Log4Shell',
			body: 'Primärquelle',
			suggestion_url: url
		});
		expect(comment).toMatchObject({ suggestion: 'Log4Shell', suggestion_url: url, kind: 'comment' });
		const reply = (more: object) =>
			callTool('reply_to_comment', {
				post_id: post.id,
				comment_id: comment.id,
				body: 'Besser so',
				...more
			});
		expect((await reply({ suggestion_url: 'https://www.bsi.bund.de/log4j' })).data).toMatchObject({
			suggestion_url: 'https://www.bsi.bund.de/log4j',
			replies: [{ suggestion: 'Log4Shell', replaced_suggestion_url: url }]
		});
		expect((await reply({ suggestion: 'Die Lücke' })).data).toMatchObject({
			suggestion: 'Die Lücke',
			suggestion_url: null
		});
		expect((await getPostById(post.id))?.body_md).toBe(post.body_md);
	});

	it('refuses links that are unsafe or have no passage', async () => {
		const post = await draft('Der Dienst `zeek` läuft.');
		const link = async (suggestion_url: string, quote?: string) =>
			(await callTool('add_comment', { post_id: post.id, quote, body: 'x', suggestion_url })).error;
		for (const url of [
			'http://example.com/',
			'https://user:pw@example.com/',
			'https://localhost/',
			'https://10.0.0.1/',
			'https://wiki.internal/',
			'javascript:alert(1)',
			''
		]) {
			expect(await link(url, 'Der Dienst')).toContain('nicht zulässig');
		}
		expect(await link('https://example.com/')).toContain('braucht ein Zitat');
		expect(await link('https://example.com/', 'zeek')).toContain('Code');
		expect(await listPostComments(post.id)).toEqual([]);
	});

	it('reads and checks the update draft of a published post', async () => {
		const post = await createPost({
			title: 'Live',
			excerpt: '',
			body_md: 'Alter Text',
			topic: 'SOC',
			status: 'published',
			...cedric
		});
		await savePostDraftRevision(post.id, { body_md: 'Neuer Text' }, 'cedric');
		expect((await callTool('get_post', { post_id: post.id })).data).toMatchObject({
			body_md: 'Neuer Text',
			is_update_draft: true
		});
		const add = (quote: string) => callTool('add_comment', { post_id: post.id, quote, body: 'x' });
		expect((await add('Alter Text')).error).toBeTruthy();
		expect((await add('Neuer Text')).error).toBeUndefined();
	});
});

describe('/mcp taxonomy tools', () => {
	let writer = '';
	const call = (name: string, args: Record<string, unknown> = {}) => callTool(name, args, writer);
	const published = (title: string, more: Partial<Post> = {}) =>
		createPost({
			title,
			excerpt: '',
			body_md: 'Text',
			topic: 'SOC',
			status: 'published',
			...cedric,
			...more
		});

	beforeAll(async () => {
		writer = (await issueApiToken(tom, 'Inhalte', 'content')).token;
	});

	it('offers write tools only to tokens with the wider scope', async () => {
		const names = async (bearer: string) => {
			const res = await send(`Bearer ${bearer}`, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
			return (await res.json()).result.tools.map((t: { name: string }) => t.name);
		};
		expect(await names(token)).not.toContain('create_topic');
		expect(await names(writer)).toEqual(expect.arrayContaining(['create_topic', 'link_posts']));
	});

	it('creates glossary terms only as drafts and refuses duplicates', async () => {
		const input = { title: 'Alarmmüdigkeit', short: 'Abstumpfen durch Alarme.', topic: 'soc' };
		const created = await call('create_glossary_term', {
			...input,
			aliases: ['Alert-Müdigkeit'],
			en_term: 'alert fatigue'
		});
		expect(await getPostById(created.data.id)).toMatchObject({
			type: 'glossar',
			status: 'draft',
			topic: 'SOC',
			...tom,
			meta: { short: input.short, aliases: ['Alert-Müdigkeit'], en_term: 'alert fatigue' }
		});
		expect(created.data.hints).toBeUndefined();
		const wordy = await call('create_glossary_term', { ...input, title: 'Was ist ein Honeypot' });
		expect(wordy.data.hints.join()).toContain('was, ist, ein');
		for (const title of ['ALARMMÜDIGKEIT', 'alert-müdigkeit', 'Alert Fatigue']) {
			expect((await call('create_glossary_term', { ...input, title })).error).toContain(
				`ID ${created.data.id}`
			);
		}
		expect(
			(await call('create_glossary_term', { ...input, title: 'Neu', topic: 'Unbekannt' })).error
		).toContain('SOC');
		expect(
			(await call('create_glossary_term', { ...input, title: 'Neu', aliases: ['neu'] })).error
		).toContain('mehrfach');
		expect((await call('find_glossary_terms', { query: 'FATIGUE' })).data).toHaveLength(1);
	});

	it('changes only the named glossary field and keeps the live version', async () => {
		const post = await published('SIEM', {
			type: 'glossar',
			tags: ['Splunk'],
			meta: { short: 'Alt', aliases: ['Logplattform'], en_term: 'Security Information' }
		});
		expect((await call('update_glossary_term', { post_id: post.id, aliases: ['siem'] })).error).toContain(
			'mehrfach'
		);
		expect(
			(await call('update_glossary_term', { post_id: post.id, aliases: ['Dup', 'dup'] })).error
		).toContain('mehrfach');
		await call('update_glossary_term', { post_id: post.id, short: 'Neu', en_term: '' });
		const stored = (await getPostById(post.id))!;
		expect(stored.meta).toEqual(post.meta);
		expect(stored.draft_revision).toMatchObject({
			title: 'SIEM',
			tags: ['Splunk'],
			body_md: 'Text',
			meta: { short: 'Neu', aliases: ['Logplattform'] }
		});
		expect(stored.draft_revision?.meta.en_term).toBeUndefined();
	});

	it('links posts, hints at unpublished targets and refuses invalid ones', async () => {
		const post = await published('Quelle');
		const live = await published('Mein Beitrag');
		const hidden = await draft('x');
		const linked = await call('link_posts', {
			post_id: post.id,
			add: ['Mein Beitrag', hidden.slug]
		});
		expect(linked.data.hint).toContain(hidden.slug);
		expect(linked.data.hint).not.toContain(live.slug);
		expect((await call('link_posts', { post_id: post.id, add: ['gibt-es-nicht'] })).error).toBeTruthy();
		expect((await call('link_posts', { post_id: post.id, add: [post.slug] })).error).toBeTruthy();
		await call('link_posts', { post_id: post.id, remove: [hidden.slug] });
		const stored = (await getPostById(post.id))!;
		expect(stored.related).toEqual([]);
		expect(stored.draft_revision?.related).toEqual([live.slug]);
	});

	it('reuses topics and syncs new ones to Git as the token owner', async () => {
		const post = await draft('x');
		expect((await call('set_post_topic', { post_id: post.id, topic: 'Kochen' })).error).toContain('SOC');
		expect((await call('create_topic', { name: 'netzwerk' })).error).toContain('„Netzwerk“');

		const bodies: string[] = [];
		vi.stubEnv('GIT_SYNC_REPO', 'test/content');
		vi.stubEnv('GIT_SYNC_TOKEN', 'test-token');
		vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
			if (init?.body) bodies.push(String(init.body));
			return init?.method === 'PUT'
				? Response.json({ content: { sha: 'a' }, commit: { html_url: 'http://localhost' } })
				: new Response('{}', { status: 404 });
		});
		try {
			await call('create_topic', { name: 'Threat Intelligence' });
			await call('set_post_topic', { post_id: post.id, topic: 'threat intelligence' });
		} finally {
			vi.unstubAllGlobals();
			vi.unstubAllEnvs();
		}
		expect(bodies).toHaveLength(2);
		for (const body of bodies) expect(JSON.parse(body).message).toContain('tom');
		expect(await getPostById(post.id)).toMatchObject({
			topic: 'Threat Intelligence',
			title: post.title,
			body_md: 'x'
		});
	});

	it('reuses tag spellings, reports new tags and refuses too many', async () => {
		await published('Mit Tag', { tags: ['CrowdSec'] });
		const post = await draft('x');
		const update = (args: object) => call('update_post_tags', { post_id: post.id, ...args });
		expect((await update({ add: ['crowdsec', 'Eigenbau'] })).data).toMatchObject({
			tags: ['CrowdSec', 'Eigenbau'],
			new_tags: ['Eigenbau']
		});
		const many = Array.from({ length: 11 }, (_, i) => `Tag ${i}`);
		expect((await update({ add: many })).error).toContain('12');
		await update({ remove: ['eigenbau'] });
		expect((await getPostById(post.id))?.tags).toEqual(['CrowdSec']);
	});
});
