import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	clearContentForRebuild,
	createFolder,
	createPost,
	getPostById,
	publishPostDraftRevision,
	resetDbInitForTests,
	savePostDraftRevision,
	setSectionVisibility,
	updatePost,
	type Post,
	type PostInput
} from './db';
import { formatPostAsMarkdown } from './agentMarkdown';
import { loadContentDetail, serveMarkdownPost } from './contentPage';
import {
	buildGitPostPath,
	formatPostForGit,
	pullAllPostsFromGit,
	rebuildAllFromGit
} from './gitSync';
import { parseGitMarkdownFile } from './gitMarkdown';
import { collectLinkWarnings } from './linking';
import { PATCH } from '../../routes/api/posts/[id]/+server';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const backends = ['local', ...(TEST_DATABASE_URL ? ['postgres'] : [])];

describe.each(backends)('former addresses (%s)', (backend) => {
	let tempDir = '';
	const previous = {
		DATABASE_URL: process.env.DATABASE_URL,
		LOCAL_DATA_PATH: process.env.LOCAL_DATA_PATH,
		DISABLE_SEED: process.env.DISABLE_SEED
	};

	beforeEach(async () => {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-old-slugs-'));
		if (backend === 'postgres') process.env.DATABASE_URL = TEST_DATABASE_URL;
		else delete process.env.DATABASE_URL;
		process.env.LOCAL_DATA_PATH = path.join(tempDir, 'store.json');
		process.env.DISABLE_SEED = 'true';
		resetDbInitForTests();
		await clearContentForRebuild();
		await setSectionVisibility('beitrag', true);
	});

	afterEach(() => {
		for (const [key, value] of Object.entries(previous)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		resetDbInitForTests();
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	const create = (slug: string, input: Partial<PostInput> = {}): Promise<Post> =>
		createPost({
			slug,
			title: slug,
			excerpt: 'Kurztext',
			body_md: 'Text',
			topic: 'SOC',
			author_name: 'Test',
			author_handle: 'test',
			status: 'published',
			...input
		});
	const visit = (slug: string, query = '', includeDrafts = false) => {
		const headers: Record<string, string> = {};
		return loadContentDetail({
			slug,
			expectedType: 'beitrag',
			includeDrafts,
			url: new URL(`https://nyxta.dev/posts/${slug}${query}`),
			setHeaders: (h) => Object.assign(headers, h)
		}).then(
			(page) => ({ page, headers, status: 200, location: '' }),
			(thrown: { status: number; location?: string }) => ({
				page: null,
				headers,
				status: thrown.status,
				location: thrown.location ?? ''
			})
		);
	};

	it('redirects in one step after several changes and keeps the query', async () => {
		const post = await create('erste-adresse');
		await updatePost(post.id, { slug: 'zweite-adresse' });
		await updatePost(post.id, { slug: 'dritte-adresse' });

		for (const old of ['erste-adresse', 'zweite-adresse']) {
			const answer = await visit(old, '?schritt=2');
			expect(answer).toMatchObject({ status: 301, location: '/posts/dritte-adresse?schritt=2' });
			expect(answer.headers['Cache-Control']).toBe('public, max-age=120');
		}
		expect((await visit('dritte-adresse')).status).toBe(200);

		const markdown = await serveMarkdownPost(
			'erste-adresse',
			false,
			new URL('https://nyxta.dev/posts/erste-adresse.md?a=1')
		);
		expect(markdown.status).toBe(301);
		expect(markdown.headers.get('Location')).toBe('/posts/dritte-adresse.md?a=1');
		const negotiated = await serveMarkdownPost(
			'zweite-adresse',
			false,
			new URL('https://nyxta.dev/posts/zweite-adresse')
		);
		expect(negotiated.headers.get('Location')).toBe('/posts/dritte-adresse');
	});

	it('remembers a slug only once an update draft is published', async () => {
		const post = await create('live-adresse');
		const draft = await savePostDraftRevision(post.id, { slug: 'neue-adresse' });
		expect(draft!.old_slugs).toEqual([]);
		expect((await visit('live-adresse')).status).toBe(200);
		expect((await visit('live-adresse', '?preview=draft', true)).status).toBe(200);

		const published = await publishPostDraftRevision(post.id);
		expect(published).toMatchObject({ slug: 'neue-adresse', old_slugs: ['live-adresse'] });
	});

	it('drops a slug from the list when the post gets it back', async () => {
		const post = await create('adresse-a');
		await updatePost(post.id, { slug: 'adresse-b' });
		const back = await updatePost(post.id, { slug: 'adresse-a' });
		expect(back).toMatchObject({ slug: 'adresse-a', old_slugs: ['adresse-b'] });
		expect((await visit('adresse-a')).status).toBe(200);
		expect((await visit('adresse-b')).location).toBe('/posts/adresse-a');
	});

	it('does not remember slugs of drafts that were never public', async () => {
		const draft = await create('neuer-entwurf', { status: 'draft' });
		const renamed = await updatePost(draft.id, { slug: 'fertiger-titel' });
		expect(renamed!.old_slugs).toEqual([]);
	});

	it('keeps old slugs reserved, but lets an existing post and a Git file win', async () => {
		const moved = await create('begehrte-adresse');
		await updatePost(moved.id, { slug: 'umgezogen' });
		expect((await create('begehrte-adresse')).slug).toBe('begehrte-adresse-2');

		const other = await create('anderer-beitrag');
		expect((await updatePost(other.id, { slug: 'begehrte-adresse' }))!.slug).toBe(
			'begehrte-adresse-3'
		);

		const fromGit = await createPost(
			{
				slug: 'begehrte-adresse',
				title: 'Aus Git',
				excerpt: '',
				body_md: 'Text',
				topic: 'SOC',
				author_name: 'Test',
				author_handle: 'test',
				status: 'draft'
			},
			{ fixedSlug: true }
		);
		expect(fromGit.slug).toBe('begehrte-adresse');
		// The draft owns the address now, so visitors get neither it nor a redirect.
		expect((await visit('begehrte-adresse')).status).toBe(404);
	});

	it('answers 404 for unpublished targets and hidden sections', async () => {
		const post = await create('war-oeffentlich');
		await updatePost(post.id, { slug: 'jetzt-anders' });
		await updatePost(post.id, { status: 'draft' });
		expect((await visit('war-oeffentlich')).status).toBe(404);
		expect(await visit('war-oeffentlich', '', true)).toMatchObject({
			status: 302,
			location: '/posts/jetzt-anders'
		});

		await updatePost(post.id, { status: 'published' });
		await setSectionVisibility('beitrag', false);
		expect((await visit('war-oeffentlich')).status).toBe(404);
		const markdown = await serveMarkdownPost(
			'war-oeffentlich',
			false,
			new URL('https://nyxta.dev/posts/war-oeffentlich.md')
		);
		expect(markdown.status).toBe(404);
	});

	it('keeps related posts, backlinks and guide steps working', async () => {
		const target = await create('ziel-alt');
		await create('quelle', { related: ['ziel-alt', 'ziel-neu'] });
		await create('mein-leitfaden', { type: 'leitfaden', meta: { steps: ['ziel-alt'] } });
		await updatePost(target.id, { slug: 'ziel-neu' });

		expect((await visit('quelle')).page!.relatedPosts.map((p) => p.slug)).toEqual(['ziel-neu']);
		const backlinks = (await visit('ziel-neu')).page!.backlinks.map((p) => p.slug);
		expect(backlinks.toSorted()).toEqual(['mein-leitfaden', 'quelle']);
		const guide = await loadContentDetail({
			slug: 'mein-leitfaden',
			expectedType: 'leitfaden',
			includeDrafts: false,
			url: new URL('https://nyxta.dev/leitfaden/mein-leitfaden')
		});
		expect(guide.guideSteps.map((s) => s.slug)).toEqual(['ziel-neu']);
	});

	it('writes old slugs to Git but not to public Markdown', async () => {
		const post = await create('alt-eins');
		const renamed = (await updatePost(post.id, { slug: 'neu-eins' }))!;
		const parsed = parseGitMarkdownFile('posts/neu-eins.md', formatPostForGit(renamed, []));
		expect(parsed.old_slugs).toEqual(['alt-eins']);
		expect(formatPostAsMarkdown(renamed)).not.toContain('old_slugs');
	});

	it('survives a full rebuild from Git, even with contested addresses', async () => {
		const files = new Map<string, string>();
		const folder = await createFolder({ name: 'SOC' });
		const add = (post: Post) =>
			files.set(buildGitPostPath(post, [folder]), formatPostForGit(post, [folder]));
		const moved = await create('alte-adresse', {
			folder_id: folder.id,
			reviewed_at: '2026-12-01',
			review_interval: '12m'
		});
		const current = (await updatePost(moved.id, { slug: 'neue-adresse' }))!;
		add(current);
		add({ ...current, slug: 'zweiter-anspruch', old_slugs: ['alte-adresse', 'zz-eigene-adresse'] });
		add({ ...current, slug: 'zz-eigene-adresse', old_slugs: [] });
		const fetchImpl: typeof fetch = async (input) => {
			const url = String(input);
			if (url.includes('/git/trees/')) {
				return Response.json({ tree: [...files.keys()].map((path) => ({ path, type: 'blob' })) });
			}
			const name = decodeURIComponent(url.match(/\/contents\/([^?]+)/)?.[1] ?? '');
			const content = files.get(name);
			if (content === undefined) return new Response('Not Found', { status: 404 });
			return Response.json({
				sha: 'sha',
				encoding: 'base64',
				content: Buffer.from(content).toString('base64')
			});
		};
		const config = { repo: 'example/content', branch: 'main', token: 'test-only' };

		const result = await rebuildAllFromGit({ config, fetchImpl });
		expect(result).toMatchObject({ errors: [], createdCount: 3 });
		expect(result.warnings.filter((w) => w.includes('old_slugs'))).toHaveLength(2);
		expect(await visit('alte-adresse')).toMatchObject({
			status: 301,
			location: '/posts/neue-adresse'
		});
		expect((await visit('zz-eigene-adresse')).status).toBe(200);
		expect(await pullAllPostsFromGit({ config, fetchImpl })).toMatchObject({
			createdCount: 0,
			updatedCount: 0,
			unchangedCount: 3
		});
	});

	it('lets the CMS remove old addresses but not add any', async () => {
		const post = await create('weg-damit');
		await updatePost(post.id, { slug: 'bleibt-hier' });
		await updatePost(post.id, { slug: 'aktuell-hier' });
		const patch = (locals: object) =>
			PATCH({
				locals,
				params: { id: String(post.id) },
				request: new Request(`https://nyxta.dev/api/posts/${post.id}`, {
					method: 'PATCH',
					body: JSON.stringify({ old_slugs: ['bleibt-hier', 'frei-erfunden'], direct: true })
				})
			} as unknown as Parameters<typeof PATCH>[0]);

		await expect(patch({})).rejects.toMatchObject({ status: 401 });
		await patch({ session: { author_name: 'Test', author_handle: 'test' } });
		expect(await getPostById(post.id)).toMatchObject({
			slug: 'aktuell-hier',
			status: 'published',
			old_slugs: ['bleibt-hier']
		});
		expect((await visit('weg-damit')).status).toBe(404);
	});
});

it('reports contested old slugs without repeating them as unknown links', () => {
	const post = (slug: string, old_slugs: string[], related: string[] = []) => ({
		slug,
		type: 'beitrag' as const,
		status: 'published' as const,
		related,
		old_slugs
	});
	expect(
		collectLinkWarnings([
			post('a', ['frueher']),
			post('b', ['frueher', 'c']),
			post('c', [], ['frueher', 'fehlt'])
		])
	).toEqual([
		'b (old_slugs): „frueher“ ist schon als alte Adresse in a eingetragen.',
		'b (old_slugs): „c“ ist die aktuelle Adresse eines anderen Beitrags und wird nicht weitergeleitet.',
		'c (related): Unbekannter Slug „fehlt“.'
	]);
});
