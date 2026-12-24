import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteCheckPost, SiteCheckResult } from '#lib/siteCheck';
import { GET } from '../../routes/api/site-check/+server';
import { POST as checkLinks } from '../../routes/api/site-check/external-links/+server';
import { fallback } from '../../routes/mcp/+server';
import { issueApiToken } from './auth';
import {
	clearContentForRebuild,
	createFolder,
	createPost,
	createTopic,
	listAllPosts,
	listConfiguredTopics,
	resetDbInitForTests,
	savePostDraftRevision,
	saveRepoAsset,
	saveUpload,
	setSectionVisibility,
	updatePost,
	type PostInput
} from './db';
import { OTHER_PUBLIC_PATHS, runExternalLinkCheck, runSiteCheck } from './siteCheck';
import { SECTION_CONFIGS } from '#lib/contentModel';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const backends = ['local', ...(TEST_DATABASE_URL ? ['postgres'] : [])];
const session = { author_name: 'Tom', author_handle: 'tom' };
const EXCERPT =
	'Diese Kurzbeschreibung nennt Thema und Nutzen des Beitrags und ist lang genug, damit die gemeinsamen Regeln sie ohne Hinweis';

describe.each(backends)('site check (%s)', (backend) => {
	let tempDir = '';
	let folderId = 0;
	let counter = 0;
	const names = ['DATABASE_URL', 'LOCAL_DATA_PATH', 'DISABLE_SEED', 'PUBLIC_SITE_URL'] as const;
	const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));

	beforeEach(async () => {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-site-check-'));
		if (backend === 'postgres') process.env.DATABASE_URL = TEST_DATABASE_URL;
		else delete process.env.DATABASE_URL;
		process.env.LOCAL_DATA_PATH = path.join(tempDir, 'store.json');
		process.env.DISABLE_SEED = 'true';
		process.env.PUBLIC_SITE_URL = 'https://nyxta.dev';
		resetDbInitForTests();
		await clearContentForRebuild();
		for (const type of ['beitrag', 'glossar', 'use-case'] as const) {
			await setSectionVisibility(type, true);
		}
		if ((await listConfiguredTopics()).length === 0) await createTopic('SOC');
		folderId = (await createFolder({ name: 'SOC' })).id;
		counter = 0;
	});

	afterEach(() => {
		vi.restoreAllMocks();
		for (const [key, value] of Object.entries(previous)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		resetDbInitForTests();
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	const create = (input: Partial<PostInput>) => {
		counter += 1;
		return createPost({
			title: `Logdaten sammeln ${counter}`,
			slug: `logdaten-sammeln-${counter}`,
			excerpt: `${EXCERPT} Nr. ${counter} besteht.`,
			body_md: 'Text',
			topic: 'SOC',
			folder_id: folderId,
			status: 'published',
			reviewed_at: new Date().toISOString().slice(0, 10),
			review_interval: '12m',
			license: 'CC-BY-SA-4.0',
			author_name: 'Tom',
			author_handle: 'tom',
			...input
		});
	};

	const problems = (result: SiteCheckResult, slug: string, field?: string) =>
		(result.posts.find((p) => p.slug === slug)?.findings ?? [])
			.filter((f) => !field || f.field === field)
			.map((f) => `${f.severity}: ${f.problem}`);

	it('says clearly when nothing is wrong and leaves clean posts out', async () => {
		await create({});
		await create({ body_md: 'Mehr dazu im [Beitrag über Logdaten](/posts/logdaten-sammeln-1).' });
		expect(await runSiteCheck()).toEqual({ checked_posts: 2, posts: [] });
	});

	it('reports required fields, placeholders, duplicates and unknown topics', async () => {
		await create({ slug: 'neuer-entwurf', title: 'Neuer Entwurf', excerpt: '', status: 'draft', topic: 'Kochen' });
		await create({ slug: 'erster-zwilling', title: 'Gleicher Titel', excerpt: `${EXCERPT} doppelt.` });
		await create({ slug: 'zweiter-zwilling', title: 'gleicher  titel', excerpt: `${EXCERPT} doppelt.` });
		await create({ slug: 'ohne-lizenz', excerpt: '', topic: 'Kochen' });
		const result = await runSiteCheck();

		expect(problems(result, 'neuer-entwurf')).toEqual([
			'hint: Der Titel ist noch der Platzhalter eines neuen Entwurfs.',
			'hint: Die Kurzbeschreibung fehlt.',
			'hint: Der Slug ist noch der Platzhalter eines neuen Entwurfs.',
			'hint: Das Thema „Kochen“ steht nicht in der Themenliste.'
		]);
		expect(problems(result, 'erster-zwilling')).toEqual([
			'hint: Steht genauso in /posts/zweiter-zwilling.',
			'hint: Steht genauso in /posts/zweiter-zwilling.'
		]);
		expect(problems(result, 'ohne-lizenz', 'excerpt')).toEqual([
			'error: Pflichtfeld für Typ `beitrag` fehlt.'
		]);
		expect(problems(result, 'ohne-lizenz', 'topic')[0]).toMatch(/^error: Unbekanntes Thema/);
	});

	it('names the less common spelling of a tag', async () => {
		await create({ tags: ['Log Analyse'] });
		await create({ tags: ['Log Analyse'] });
		await create({ slug: 'andere-schreibweise', tags: ['Log-Analyse'] });
		const result = await runSiteCheck();
		expect(result.posts.map((p) => p.slug)).toEqual(['andere-schreibweise']);
		expect(problems(result, 'andere-schreibweise')).toEqual([
			'hint: „Log-Analyse“ heißt in anderen Beiträgen „Log Analyse“.'
		]);
	});

	it('checks related posts and sources, and accepts former slugs', async () => {
		const renamed = await create({ slug: 'alter-name' });
		await updatePost(renamed.id, { slug: 'neuer-name' });
		await create({ slug: 'noch-geheim', status: 'draft' });
		await create({
			slug: 'mit-verweisen',
			related: ['alter-name', 'noch-geheim', 'gibt-es-nicht'],
			sources: [
				'https://example.com/a?utm_source=x',
				'[Leitfaden – BSI](https://example.com/b)',
				'[Leitfaden – BSI](https://www.example.com/b/)'
			]
		});
		const result = await runSiteCheck();
		expect(problems(result, 'mit-verweisen', 'related')).toEqual([
			'error: Unbekannter Slug „gibt-es-nicht“.',
			'hint: „noch-geheim“ ist nicht veröffentlicht (Status: draft) und wird nicht angezeigt.'
		]);
		expect(problems(result, 'mit-verweisen', 'sources')).toEqual([
			'hint: Quelle 1: Unvollständig: Titel und Herausgeber fehlen.',
			'hint: Quelle 1: Tracking-Parameter entfernen: utm_source.',
			'hint: Quelle 3: Doppelt, steht schon in Quelle 2.'
		]);
	});

	it('checks link texts, internal links, sections and alternative texts', async () => {
		const uploadId = await saveUpload('a.png', 'image/png', Buffer.from('x'), 'tom');
		await saveRepoAsset('downloads/plan.md', 'text/markdown', Buffer.from('x'));
		await setSectionVisibility('use-case', false);
		await create({ slug: 'noch-geheim', status: 'draft' });
		const body = [
			'## Erster Teil',
			'https://example.com/roh?a=1&b=2 und [hier](https://example.com/x) und [Doku](https://example.com/y).',
			'[Entwurf](/posts/noch-geheim), [Tippfehler](/posts/tippfehler), [Seite](/gibt-es-nicht/), [Über uns](/about).',
			'[Absolut](https://www.nyxta.dev/posts/auch-weg.md), [Fälle](/use-cases), [Suche](/suche?q=x).',
			'[Teil eins](#erster-teil), [Teil zwei](#zweiter-teil), [Mail](mailto:a@example.com).',
			`[Plan](/downloads/plan.md), [Weg](/downloads/weg.md), ![](/uploads/${uploadId}), ![Diagramm](/uploads/${uploadId})`,
			'`https://example.com/code` und <a href="/posts/html-link">HTML</a>'
		].join('\n\n');
		await create({ slug: 'viele-links', body_md: body });
		const result = await runSiteCheck();
		expect(problems(result, 'viele-links')).toEqual([
			'error: Der Beitrag ist nicht veröffentlicht: /posts/noch-geheim',
			'error: Den Beitrag gibt es nicht: /posts/tippfehler',
			'error: Die Seite gibt es nicht: /gibt-es-nicht/',
			'error: Den Beitrag gibt es nicht: https://www.nyxta.dev/posts/auch-weg.md',
			'error: Der Bereich ist ausgeblendet: /use-cases',
			'error: Den Abschnitt gibt es nicht: #zweiter-teil',
			'error: Die Datei gibt es nicht: /downloads/weg.md',
			'error: Den Beitrag gibt es nicht: /posts/html-link',
			'hint: Nackte Adresse statt Linktext: https://example.com/roh?a=1&b=2',
			'hint: Der Linktext „hier“ sagt nicht, wohin er führt: https://example.com/x',
			`hint: Bild ohne Alternativtext: /uploads/${uploadId}`
		]);
	});

	it('says which version was checked and reports overdue reviews', async () => {
		const live = await create({ slug: 'offener-entwurf', reviewed_at: '2020-01-01' });
		await savePostDraftRevision(live.id, { body_md: '[Weg](/posts/weg)' });
		const [post] = (await runSiteCheck()).posts;
		expect(post.checked_version).toBe('update_draft');
		expect(post.findings.map((f) => f.problem)).toEqual([
			'Den Beitrag gibt es nicht: /posts/weg',
			'Die Prüfung vom 2020-01-01 ist abgelaufen.'
		]);
	});

	it('gives the same findings for one post, for all posts and through the connector, and changes nothing', async () => {
		const first = await create({ slug: 'erster-zwilling', title: 'Gleicher Titel' });
		await create({ slug: 'zweiter-zwilling', title: 'Gleicher Titel' });
		await create({ slug: 'nur-entwurf', status: 'draft', title: 'Gleicher Titel' });
		const clean = await create({});
		const before = await listAllPosts();

		const load = async (query: string, user: typeof session | null = session) => {
			const url = new URL(`http://localhost/api/site-check${query}`);
			const event = { locals: { session: user }, url } as unknown as Parameters<typeof GET>[0];
			return (await GET(event)).json() as Promise<SiteCheckResult>;
		};
		const all = await load('');
		const published = await load('?published=1');
		const single = await load(`?post=${first.id}`);
		const ofFirst = (posts: SiteCheckPost[]) => posts.find((p) => p.id === first.id);
		expect(all.checked_posts).toBe(4);
		expect(published.checked_posts).toBe(3);
		expect(published.posts.map((p) => p.slug).sort()).toEqual(['erster-zwilling', 'zweiter-zwilling']);
		expect(single.posts).toEqual([ofFirst(all.posts)]);
		expect(ofFirst(published.posts)).toEqual(ofFirst(all.posts));
		expect((await load(`?post=${clean.id}`)).posts).toMatchObject([{ id: clean.id, findings: [] }]);

		const { token } = await issueApiToken(session, 'Test', 'comments');
		const callTool = async (name: string, args: unknown) => {
			const request = new Request('http://localhost/mcp', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Accept: 'application/json, text/event-stream',
					Authorization: `Bearer ${token}`
				},
				body: JSON.stringify({
					jsonrpc: '2.0',
					id: 1,
					method: 'tools/call',
					params: { name, arguments: args }
				})
			});
			const res = await fallback({ request } as Parameters<typeof fallback>[0]);
			return (await res.json()).result.content[0].text as string;
		};
		expect(JSON.parse(await callTool('check_content', { post_id: first.id }))).toEqual(single);
		expect(JSON.parse(await callTool('check_content', {}))).toEqual(all);
		expect(await callTool('check_content', { post_id: 99_999 })).toContain('nicht gefunden');
		expect(JSON.parse(await callTool('get_post', { post_id: first.id })).sources).toEqual([]);

		await expect(load('', null)).rejects.toMatchObject({ status: 401 });
		await expect(load('?post=99999')).rejects.toMatchObject({ status: 404 });
		await expect(load('?post=abc')).rejects.toMatchObject({ status: 404 });
		expect(await listAllPosts()).toEqual(before);
	});

	it('requests only external links of live versions, each address once', async () => {
		const live = await create({
			slug: 'mit-links',
			body_md: '[A](https://example.com/a#eins) [B](https://example.com/a#zwei) [C](/posts/x) [D](https://example.com/weg)',
			sources: ['[Titel – Verlag](https://example.com/zu)', 'https://nyxta.dev/posts/x']
		});
		await savePostDraftRevision(live.id, { body_md: '[Geheim](https://example.com/geheim)' });
		const draft = await create({ status: 'draft', body_md: '[Entwurf](https://example.com/entwurf)' });
		const requested: string[] = [];
		const requestHead = async (url: URL) => {
			requested.push(url.href);
			return { status: { '/a': 200, '/weg': 404 }[url.pathname] ?? 403, location: null };
		};
		const result = await runExternalLinkCheck({}, requestHead);
		expect(requested.sort()).toEqual(['a', 'weg', 'zu'].map((p) => `https://example.com/${p}`));
		expect(result).toMatchObject({ checked_posts: 1, checked_links: 3 });
		expect(problems(result, 'mit-links')).toEqual([
			'error: https://example.com/weg: Antwortet mit HTTP 404.',
			'hint: https://example.com/zu: Nicht prüfbar (HTTP 403).'
		]);
		expect(await runExternalLinkCheck({ postId: draft.id }, requestHead)).toMatchObject({
			checked_links: 0,
			posts: []
		});
		expect(requested).toHaveLength(3);
	});

	it('protects the external check with a login', async () => {
		const call = (user: typeof session | null, body: unknown) =>
			checkLinks({
				locals: { session: user },
				request: new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) })
			} as unknown as Parameters<typeof checkLinks>[0]);
		await expect(call(null, {})).rejects.toMatchObject({ status: 401 });
		await expect(call(session, { postId: 99_999 })).rejects.toMatchObject({ status: 404 });
		expect(await (await call(session, {})).json()).toMatchObject({ checked_links: 0 });
	});
});

it('knows every public route outside the content sections', () => {
	const sections = new Set(Object.values(SECTION_CONFIGS).map(({ segment }) => segment));
	const routes = fs
		.readdirSync('src/routes', { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map(({ name }) => name)
		.filter((name) => !sections.has(name) && !['api', 'downloads', 'rules', 'uploads'].includes(name));
	expect([...OTHER_PUBLIC_PATHS].sort()).toEqual([...routes, ...fs.readdirSync('static')].sort());
});
