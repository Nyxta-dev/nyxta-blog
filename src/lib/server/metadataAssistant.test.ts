import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../routes/api/posts/[id]/metadata-suggestions/+server';
import { createPost, getPostById, setSectionVisibility, updatePost } from './db';
import { MAX_TEXT_CHARS } from './metadataAssistant';

let tmpDir = '';
let handle = 0;
const fetchMock = vi.fn<typeof fetch>();
const answerWith = (content: unknown) =>
	fetchMock.mockImplementation(async () =>
		Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] })
	);
const sent = () => JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
const input = () => JSON.parse(sent().messages[1].content);
const pick = (wert: string) => ({ wert, grund: 'Passt.' });
const source = (url: string, titel: string | null = null, herausgeber: string | null = null) => ({
	url,
	titel,
	herausgeber,
	grund: 'Belegt die Aussage.'
});
const nothing = { excerpt: null, slug: null, topic: null, tags: [], related: [], sources: [] };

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
			expect((await ask(post.id)).body, slug).toEqual(nothing);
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

	it('suggests an excerpt only when it follows the rules', async () => {
		const post = await newPost({ excerpt: `${'x'.repeat(130)}.` });
		const cases: [string, string | null][] = [
			[`Ein SIEM sammelt Protokolle\n aus vielen Quellen und ${'x'.repeat(90)}.`, 'fits'],
			['Zu kurz.', null],
			['x'.repeat(221), null],
			[`Ein SIEM sammelt Protokolle. Es hilft beim Erkennen. X${'x'.repeat(100)}.`, null],
			[post.excerpt, null]
		];
		for (const [text, expected] of cases) {
			answerWith({ kurzbeschreibung: pick(text) });
			const { excerpt } = (await ask(post.id)).body;
			expect(excerpt?.value ?? null, text).toBe(expected && text.replace(/\s+/g, ' '));
		}
		expect(sent().messages[0].content).toContain('120 bis 220 Zeichen');
	});

	it('suggests only public posts that are not linked yet', async () => {
		const live = (slug: string, over = {}) =>
			newPost({ title: slug, slug, status: 'published', ...over });
		await live('anderes-thema', { topic: 'Netzwerk', tags: [] });
		await live('siem-aufbau');
		await live('schon-verknuepft');
		await live('ein-schritt');
		await live('versteckt', { type: 'glossar' });
		await newPost({ title: 'Entwurf', slug: 'nur-entwurf' });
		await setSectionVisibility('glossar', false);
		const post = await live('eigener-beitrag');
		const body = { related: ['schon-verknuepft'], meta: { steps: ['ein-schritt'] } };
		answerWith({
			verwandte: [
				'erfunden',
				'eigener-beitrag',
				'schon-verknuepft',
				'ein-schritt',
				'versteckt',
				'nur-entwurf',
				'siem-aufbau',
				'siem-aufbau'
			].map(pick)
		});
		expect((await ask(post.id, body)).body).toEqual({
			...nothing,
			related: [{ value: 'siem-aufbau', title: 'siem-aufbau', reason: 'Passt.' }]
		});
		const offered = input().inhalte.map((p: { slug: string }) => p.slug);
		expect(offered[0]).toBe('siem-aufbau');
		expect(offered).toContain('anderes-thema');
		for (const slug of ['eigener-beitrag', 'schon-verknuepft', 'versteckt', 'nur-entwurf']) {
			expect(offered).not.toContain(slug);
		}
	});

	it('formats links from the text and the sources field', async () => {
		const post = await newPost({
			body_md:
				'Laut MITRE hilft [Valid Accounts](https://attack.mitre.org/techniques/T1078/?utm_source=x).\n\n' +
				'Siehe [Logging Guide](https://logs.example.org/guide).',
			sources: ['CrowdSec Doku, CrowdSec, https://doc.crowdsec.net/', 'https://bare.example.org/']
		});
		answerWith({
			quellen: [
				source('https://attack.mitre.org/techniques/T1078', 'Valid Accounts', 'MITRE'),
				source('https://logs.example.org/guide', 'Logging Guide'),
				source('https://doc.crowdsec.net/', 'CrowdSec Doku', 'CrowdSec'),
				source('https://bare.example.org/')
			]
		});
		const { sources } = (await ask(post.id)).body;
		expect(sources).toEqual([
			{
				value: '[Valid Accounts – MITRE](https://attack.mitre.org/techniques/T1078/)',
				reason: 'Belegt die Aussage.',
				replaces: null,
				incomplete: ''
			},
			{
				value: '[Logging Guide](https://logs.example.org/guide)',
				reason: 'Belegt die Aussage.',
				replaces: null,
				incomplete: 'Unvollständig: Herausgeber fehlt.'
			},
			{
				value: '[CrowdSec Doku – CrowdSec](https://doc.crowdsec.net/)',
				reason: 'Belegt die Aussage.',
				replaces: post.sources[0],
				incomplete: ''
			}
		]);
		expect((await getPostById(post.id))?.sources).toEqual(post.sources);
	});

	it('rejects invented sources, titles and publishers', async () => {
		const post = await newPost({
			body_md:
				'Ein SIEM sammelt [Protokolle](https://real.example.org/pfad-im-link).\n\n' +
				'`https://code.example.org`\n\n```\n[Code](https://block.example.org)\n```\n\n' +
				'[Eigener Beitrag](https://nyxta.dev/posts/a) und [Mail](mailto:a@example.org)',
			sources: [
				'https://bare.example.org/leitfaden-siem',
				'[Fertig – Verlag](https://done.example.org)',
				'Zwei: https://eins.example.org und https://zwei.example.org'
			]
		});
		answerWith({
			quellen: [
				source('https://erfunden.example.org/', 'Protokolle', 'SIEM'),
				source('https://real.example.org/anderer-pfad', 'Protokolle', 'SIEM'),
				source('javascript:alert(1)', 'Protokolle', 'SIEM'),
				source('https://code.example.org', 'Protokolle', 'SIEM'),
				source('https://block.example.org', 'Protokolle', 'SIEM'),
				source('https://nyxta.dev/posts/a', 'Protokolle', 'SIEM'),
				source('https://bare.example.org/leitfaden-siem', 'Leitfaden SIEM', 'Example'),
				source('https://done.example.org', 'Protokolle', 'SIEM'),
				source('https://eins.example.org', 'Protokolle', 'SIEM'),
				source('https://real.example.org/pfad-im-link', 'Protokolle', 'Erfundener Verlag'),
				source('https://real.example.org/pfad-im-link', 'Protokolle', 'SIEM'),
				null,
				'https://real.example.org/pfad-im-link'
			]
		});
		expect((await ask(post.id)).body).toEqual({
			...nothing,
			sources: [
				{
					value: '[Protokolle](https://real.example.org/pfad-im-link)',
					reason: 'Belegt die Aussage.',
					replaces: null,
					incomplete: 'Unvollständig: Herausgeber fehlt.'
				}
			]
		});
		expect(input().links.map((l: { url: string }) => l.url)).toEqual([
			'https://bare.example.org/leitfaden-siem',
			'https://real.example.org/pfad-im-link'
		]);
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
