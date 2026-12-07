import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	createPost,
	discardPostDraftRevision,
	getPostById,
	getPostBySlug,
	listPublishedPosts,
	publishPostDraftRevision,
	resetDbInitForTests,
	savePostDraftRevision,
	updatePost,
	type Folder,
	type Post
} from './db';
import { loadContentDetail } from './contentPage';
import { collabHub } from './collab';
import {
	buildGitDraftRevisionPath,
	buildGitPostPath,
	formatDraftRevisionForGit,
	formatPostForGit,
	pullAllPostsFromGit,
	resetGitSyncStateForTests,
	syncAllPostsToGit,
	syncGitHubPushWebhook,
	syncPostToGit,
	type GitSyncConfig
} from './gitSync';
import { getEditablePostFields, hasUpdateDraft } from '#lib/contentModel';

describe('Update Drafts (Issue #16)', () => {
	let tempDir: string;
	let tempStore: string;
	const prevDbUrl = process.env.DATABASE_URL;
	const prevLocalPath = process.env.LOCAL_DATA_PATH;
	const prevDisableSeed = process.env.DISABLE_SEED;

	beforeEach(() => {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-draft-rev-'));
		tempStore = path.join(tempDir, 'store.json');
		delete process.env.DATABASE_URL;
		process.env.LOCAL_DATA_PATH = tempStore;
		process.env.DISABLE_SEED = 'true';
		resetDbInitForTests();
		resetGitSyncStateForTests();
		collabHub.clearAll();
	});

	afterEach(() => {
		collabHub.clearAll();
		if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
		else process.env.DATABASE_URL = prevDbUrl;
		if (prevLocalPath === undefined) delete process.env.LOCAL_DATA_PATH;
		else process.env.LOCAL_DATA_PATH = prevLocalPath;
		if (prevDisableSeed === undefined) delete process.env.DISABLE_SEED;
		else process.env.DISABLE_SEED = prevDisableSeed;
		resetDbInitForTests();
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	async function createPublishedSample(): Promise<Post> {
		return createPost({
			slug: 'siem-hardening',
			title: 'SIEM-Härtung im Betrieb',
			type: 'beitrag',
			excerpt: 'Live-Kurzfassung.',
			body_md: '## Live-Stand\n\nVeröffentlichter Inhalt.',
			topic: 'SOC',
			tags: ['SIEM'],
			author_name: 'Tom',
			author_handle: 'tom',
			status: 'published',
			reviewed_at: '2026-12-06',
			review_interval: '12m',
			license: 'CC-BY-SA-4.0'
		});
	}

	it('keeps published content untouched while editing, allows discard, and publishes atomically', async () => {
		const live = await createPublishedSample();
		expect(live.status).toBe('published');
		expect(live.issue_number).toBe(1);
		expect(hasUpdateDraft(live)).toBe(false);

		// 1. Save revision edits on published post
		const withDraft = await savePostDraftRevision(
			live.id,
			{
				title: 'SIEM-Härtung im Betrieb (Überarbeitet)',
				excerpt: 'Neue Kurzfassung im Entwurf.',
				body_md: '## Entwurf\n\nNoch nicht live.'
			},
			'tom'
		);
		expect(withDraft).not.toBeNull();
		expect(hasUpdateDraft(withDraft!)).toBe(true);

		// Live fields stay completely unchanged!
		expect(withDraft!.title).toBe('SIEM-Härtung im Betrieb');
		expect(withDraft!.body_md).toBe('## Live-Stand\n\nVeröffentlichter Inhalt.');
		expect(withDraft!.draft_revision?.title).toBe('SIEM-Härtung im Betrieb (Überarbeitet)');
		expect(withDraft!.draft_revision?.body_md).toBe('## Entwurf\n\nNoch nicht live.');

		// Public queries still return ONLY the live content
		const pubList = await listPublishedPosts();
		expect(pubList).toHaveLength(1);
		expect(pubList[0].title).toBe('SIEM-Härtung im Betrieb');
		expect(pubList[0].body_md).toBe('## Live-Stand\n\nVeröffentlichter Inhalt.');

		const bySlug = await getPostBySlug('siem-hardening', false);
		expect(bySlug?.title).toBe('SIEM-Härtung im Betrieb');

		// Editable fields helper returns the working revision
		const editable = getEditablePostFields(withDraft!);
		expect(editable.title).toBe('SIEM-Härtung im Betrieb (Überarbeitet)');
		expect(editable.body_md).toBe('## Entwurf\n\nNoch nicht live.');

		// 2. Reverting edits back to match live automatically clears draft_revision
		const reverted = await savePostDraftRevision(
			live.id,
			{
				title: 'SIEM-Härtung im Betrieb',
				excerpt: 'Live-Kurzfassung.',
				body_md: '## Live-Stand\n\nVeröffentlichter Inhalt.'
			},
			'tom'
		);
		expect(hasUpdateDraft(reverted!)).toBe(false);

		// 3. Create another draft and discard it explicitly
		await savePostDraftRevision(live.id, { body_md: '## Temp\n\nVerwerfen.' }, 'tom');
		const discarded = await discardPostDraftRevision(live.id);
		expect(hasUpdateDraft(discarded!)).toBe(false);
		expect(discarded!.body_md).toBe('## Live-Stand\n\nVeröffentlichter Inhalt.');

		// 4. Create draft again and publish it live
		await savePostDraftRevision(
			live.id,
			{
				title: 'SIEM-Härtung 2.0',
				body_md: '## Neu\n\nJetzt live.'
			},
			'tom'
		);
		const published = await publishPostDraftRevision(live.id);
		expect(published).not.toBeNull();
		expect(published!.status).toBe('published');
		expect(published!.issue_number).toBe(1);
		expect(published!.published_at).toBe(live.published_at);
		expect(hasUpdateDraft(published!)).toBe(false);
		expect(published!.title).toBe('SIEM-Härtung 2.0');
		expect(published!.body_md).toBe('## Neu\n\nJetzt live.');

		// 5. Unpublishing clears any draft_revision
		await savePostDraftRevision(live.id, { body_md: '## Noch eine Änderung' }, 'tom');
		const unpublished = await updatePost(live.id, {
			status: 'draft',
			body_md: '## Noch eine Änderung'
		});
		expect(unpublished!.status).toBe('draft');
		expect(unpublished!.draft_revision).toBeNull();
		expect(unpublished!.body_md).toBe('## Noch eine Änderung');
	});

	it('serves live content publicly and only exposes update draft preview to authenticated editors', async () => {
		const live = await createPublishedSample();
		await savePostDraftRevision(
			live.id,
			{
				title: 'Geheimer Änderungsentwurf',
				body_md: '## Unveröffentlicht\n\nNur für Redakteure sichtbar.'
			},
			'tom'
		);

		// Unauthenticated visitor even with ?preview=draft gets live version
		const anonHeaders: Record<string, string> = {};
		const anon = await loadContentDetail({
			slug: 'siem-hardening',
			expectedType: 'beitrag',
			includeDrafts: false,
			url: new URL('https://nyxta.dev/posts/siem-hardening?preview=draft'),
			setHeaders: (h) => Object.assign(anonHeaders, h)
		});
		expect(anon.post.title).toBe('SIEM-Härtung im Betrieb');
		expect(anon.post.bodyHtml).toContain('Veröffentlichter Inhalt.');
		expect(anon.post.bodyHtml).not.toContain('Nur für Redakteure sichtbar.');
		expect(anon.post.isUpdateDraftPreview).toBe(false);

		// Authenticated editor without ?preview=draft also sees live version
		const editorLive = await loadContentDetail({
			slug: 'siem-hardening',
			expectedType: 'beitrag',
			includeDrafts: true,
			url: new URL('https://nyxta.dev/posts/siem-hardening')
		});
		expect(editorLive.post.title).toBe('SIEM-Härtung im Betrieb');
		expect(editorLive.post.isUpdateDraftPreview).toBe(false);

		// Authenticated editor WITH ?preview=draft sees the update draft with private no-store header
		const previewHeaders: Record<string, string> = {};
		const editorPreview = await loadContentDetail({
			slug: 'siem-hardening',
			expectedType: 'beitrag',
			includeDrafts: true,
			url: new URL('https://nyxta.dev/posts/siem-hardening?preview=draft'),
			setHeaders: (h) => Object.assign(previewHeaders, h)
		});
		expect(editorPreview.post.title).toBe('Geheimer Änderungsentwurf');
		expect(editorPreview.post.bodyHtml).toContain('Nur für Redakteure sichtbar.');
		expect(editorPreview.post.isUpdateDraftPreview).toBe(true);
		expect(previewHeaders['Cache-Control']).toBe('private, no-store');
	});

	it('seeds collab rooms from draft_revision when an update draft is active', async () => {
		const live = await createPublishedSample();
		const withDraft = (await savePostDraftRevision(
			live.id,
			{
				title: 'Collab Entwurfstitel',
				body_md: '## Arbeitsstand'
			},
			'tom'
		))!;

		const events: Array<{ event: string; data: unknown }> = [];
		const leave = collabHub.join(withDraft, {
			clientId: 777,
			sessionId: 'sess-1',
			name: 'Tom',
			handle: 'tom',
			send: (event, data) => events.push({ event, data })
		});

		const init = events.find((e) => e.event === 'init');
		expect(init).toBeDefined();
		const payload = init!.data as { role: string; post: { title: string; body_md: string } };
		expect(payload.role).toBe('seed');
		expect(payload.post.title).toBe('Collab Entwurfstitel');
		expect(payload.post.body_md).toBe('## Arbeitsstand');
		leave();
	});

	it('syncs update drafts to drafts/ in Git without altering posts/ and reconstructs both on pull/webhook', async () => {
		const testConfig: GitSyncConfig = {
			repo: 'Nyxta-dev/nyxta-blog-content',
			branch: 'main',
			token: 'ghp_test_only'
		};
		const folders: Folder[] = [
			{
				id: 1,
				name: 'SOC',
				slug: 'soc',
				parent_id: null,
				created_at: '2026-12-06T10:00:00.000Z',
				updated_at: '2026-12-06T10:00:00.000Z'
			}
		];

		const files = new Map<string, { sha: string; content: string }>();
		const fakeFetch: typeof fetch = async (input, init) => {
			const url = String(input);
			const method = (init?.method || 'GET').toUpperCase();

			if (url.includes('/git/trees/')) {
				return new Response(
					JSON.stringify({
						tree: [...files.keys()].map((p) => ({ path: p, type: 'blob' }))
					}),
					{ status: 200 }
				);
			}

			const match = url.match(/\/contents\/([^?]+)/);
			const filePath = match ? decodeURIComponent(match[1]) : '';

			if (method === 'GET') {
				const existing = files.get(filePath);
				if (!existing) return new Response('Not Found', { status: 404 });
				return new Response(
					JSON.stringify({
						sha: existing.sha,
						encoding: 'base64',
						content: Buffer.from(existing.content, 'utf-8').toString('base64')
					}),
					{ status: 200 }
				);
			}
			if (method === 'PUT') {
				const body = JSON.parse(String(init?.body)) as { content: string };
				files.set(filePath, {
					sha: `sha-${files.size + 1}`,
					content: Buffer.from(body.content, 'base64').toString('utf-8')
				});
				return new Response(
					JSON.stringify({ commit: { html_url: 'https://github.com/Nyxta-dev/nyxta-blog-content/commit/1' } }),
					{ status: 200 }
				);
			}
			if (method === 'DELETE') {
				files.delete(filePath);
				return new Response(JSON.stringify({ commit: {} }), { status: 200 });
			}
			return new Response('Unhandled', { status: 500 });
		};

		const live: Post = {
			id: 1,
			issue_number: 1,
			slug: 'siem-hardening',
			title: 'SIEM-Härtung',
			type: 'beitrag',
			excerpt: 'Live-Stand.',
			body_md: '## Live\n\nOriginal.',
			topic: 'SOC',
			tags: ['SIEM'],
			folder_id: 1,
			cover_image: null,
			cover_caption: null,
			author_name: 'Tom',
			author_handle: 'tom',
			status: 'published',
			reviewed_at: '2026-12-06',
			review_interval: '12m',
			license: 'CC-BY-SA-4.0',
			related: [],
			sources: [],
			ai_assist: null,
			meta: {},
			draft_revision: null,
			published_at: '2026-12-06T12:00:00.000Z',
			created_at: '2026-12-06T12:00:00.000Z',
			updated_at: '2026-12-06T12:00:00.000Z'
		};

		// Seed live post in Git
		await syncPostToGit(live, folders, { config: testConfig, fetchImpl: fakeFetch, actor: 'tom' });
		const livePath = buildGitPostPath(live, folders);
		const originalLiveContent = files.get(livePath)!.content;

		// Save update draft only -> writes drafts/soc/siem-hardening.md and keeps posts/soc/siem-hardening.md untouched
		const withDraft: Post = {
			...live,
			draft_revision: {
				slug: live.slug,
				title: 'SIEM-Härtung (Revision)',
				type: 'beitrag',
				excerpt: 'Überarbeitet.',
				body_md: '## Revision\n\nNeu.',
				topic: 'SOC',
				tags: ['SIEM'],
				folder_id: 1,
				cover_image: null,
				cover_caption: null,
				reviewed_at: '2026-12-06',
				review_interval: '12m',
				license: 'CC-BY-SA-4.0',
				related: [],
				sources: [],
				ai_assist: null,
				meta: {},
				updated_at: '2026-12-07T12:00:00.000Z',
				updated_by: 'tom'
			}
		};
		const draftPath = buildGitDraftRevisionPath(withDraft, folders)!;
		expect(draftPath).toBe('drafts/soc/siem-hardening.md');
		expect(formatDraftRevisionForGit(withDraft, folders)).toContain('status: "draft"');

		const draftSync = await syncPostToGit(withDraft, folders, {
			draftRevisionOnly: true,
			config: testConfig,
			fetchImpl: fakeFetch,
			actor: 'tom'
		});
		expect(draftSync.synced).toBe(true);
		expect(files.get(livePath)!.content).toBe(originalLiveContent);
		expect(files.has(draftPath)).toBe(true);
		expect(files.get(draftPath)!.content).toContain('SIEM-Härtung (Revision)');

		// Full sync with pruneOrphans preserves BOTH live and update-draft files
		const fullSync = await syncAllPostsToGit([withDraft], folders, {
			config: testConfig,
			fetchImpl: fakeFetch,
			actor: 'tom',
			pruneOrphans: true
		});
		expect(fullSync.errors).toEqual([]);
		expect(fullSync.deletedCount).toBe(0);
		expect(files.has(livePath)).toBe(true);
		expect(files.has(draftPath)).toBe(true);

		// Pull into a fresh DB reconstructs BOTH live post and its draft_revision
		const pullRes = await pullAllPostsFromGit({
			config: testConfig,
			fetchImpl: fakeFetch,
			siteUrl: 'https://nyxta.dev'
		});
		expect(pullRes.errors).toEqual([]);
		const pulled = await getPostBySlug('siem-hardening', true);
		expect(pulled).not.toBeNull();
		expect(pulled!.status).toBe('published');
		expect(pulled!.title).toBe('SIEM-Härtung');
		expect(pulled!.body_md).toBe('## Live\n\nOriginal.');
		expect(hasUpdateDraft(pulled!)).toBe(true);
		expect(pulled!.draft_revision?.title).toBe('SIEM-Härtung (Revision)');
		expect(pulled!.draft_revision?.body_md).toBe('## Revision\n\nNeu.');

		// Webhook removing drafts/soc/siem-hardening.md clears draft_revision WITHOUT deleting live post
		files.delete(draftPath);
		const webhookRes = await syncGitHubPushWebhook(
			{
				ref: 'refs/heads/main',
				repository: { full_name: 'Nyxta-dev/nyxta-blog-content' },
				commits: [
					{
						message: 'chore: discard update draft',
						removed: [draftPath]
					}
				]
			},
			{ config: testConfig, fetchImpl: fakeFetch }
		);
		expect(webhookRes.errors).toEqual([]);
		expect(webhookRes.deletedCount).toBe(0);
		const afterDiscard = await getPostById(pulled!.id);
		expect(afterDiscard).not.toBeNull();
		expect(afterDiscard!.status).toBe('published');
		expect(afterDiscard!.title).toBe('SIEM-Härtung');
		expect(hasUpdateDraft(afterDiscard!)).toBe(false);

		// Publishing from CMS pushes updated posts/ and deletes old drafts/
		files.set(draftPath, { sha: 'sha-temp', content: formatPostForGit(withDraft, folders) });
		const publishedPost: Post = {
			...live,
			title: 'SIEM-Härtung (Revision)',
			body_md: '## Revision\n\nNeu.',
			draft_revision: null
		};
		await syncPostToGit(publishedPost, folders, {
			previousPath: livePath,
			previousDraftPath: draftPath,
			config: testConfig,
			fetchImpl: fakeFetch,
			actor: 'tom'
		});
		expect(files.has(livePath)).toBe(true);
		expect(files.get(livePath)!.content).toContain('SIEM-Härtung (Revision)');
		expect(files.has(draftPath)).toBe(false);
	});
});
