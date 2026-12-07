import { beforeEach, describe, expect, it } from 'vitest';
import {
	buildGitPostPath,
	deletePostFromGit,
	formatPostForGit,
	pullAllPostsFromGit,
	resetGitSyncStateForTests,
	syncAllPostsToGit,
	syncGitHubPushWebhook,
	syncPostToGit,
	type GitPullStore,
	type GitSyncConfig
} from './gitSync';
import type { Folder, FolderInput, Post, PostInput } from './db';
import { slugify } from '#lib/slug';

const folders: Folder[] = [
	{
		id: 1,
		name: 'Sicherheit',
		slug: 'sicherheit',
		parent_id: null,
		created_at: '2026-12-06T10:00:00.000Z',
		updated_at: '2026-12-06T10:00:00.000Z'
	},
	{
		id: 2,
		name: 'WAF',
		slug: 'waf',
		parent_id: 1,
		created_at: '2026-12-06T10:00:00.000Z',
		updated_at: '2026-12-06T10:00:00.000Z'
	}
];

const publishedPost: Post = {
	id: 1,
	issue_number: 1,
	slug: 'crowdsec-waf',
	title: 'CrowdSec WAF',
	type: 'beitrag',
	excerpt: 'Zweistufiger Schutz.',
	body_md: '## Setup\n\nFertig.',
	topic: 'Netzwerk',
	tags: ['WAF'],
	folder_id: 2,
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
	published_at: '2026-12-06T12:00:00.000Z',
	created_at: '2026-12-06T12:00:00.000Z',
	updated_at: '2026-12-06T12:00:00.000Z'
};

const draftPost: Post = {
	...publishedPost,
	id: 2,
	issue_number: null,
	slug: 'wireguard-ideen',
	title: 'WireGuard Ideen',
	folder_id: null,
	status: 'draft',
	published_at: null
};

const testConfig: GitSyncConfig = {
	repo: 'Nyxta-dev/nyxta-blog-content',
	branch: 'main',
	token: 'ghp_test_token_only'
};

describe('gitSync', () => {
	beforeEach(() => {
		resetGitSyncStateForTests();
	});

	it('maps published and draft posts with folder hierarchies to clean repo paths', () => {
		expect(buildGitPostPath(publishedPost, folders)).toBe('posts/sicherheit/waf/crowdsec-waf.md');
		expect(buildGitPostPath(draftPost, folders)).toBe('drafts/wireguard-ideen.md');
	});

	it('includes status and folder path in Git YAML frontmatter', () => {
		const md = formatPostForGit(publishedPost, folders, 'https://nyxta.dev');
		expect(md).toContain('status: "published"');
		expect(md).toContain('folder: "Sicherheit / WAF"');
	});

	it('skips cleanly when config is null', async () => {
		const res = await syncPostToGit(publishedPost, folders, { config: null });
		expect(res.skipped).toBe(true);
		expect(res.synced).toBe(false);
	});

	it('creates a file, moves old path on rename/folder change, and skips no-op writes', async () => {
		const files = new Map<string, { sha: string; content: string }>();
		const calls: Array<{ method: string; url: string }> = [];

		const fakeFetch: typeof fetch = async (input, init) => {
			const url = String(input);
			const method = (init?.method || 'GET').toUpperCase();
			calls.push({ method, url });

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
					JSON.stringify({ commit: { html_url: 'https://github.com/Nyxta-dev/nyxta-blog-content/commit/abc' } }),
					{ status: 200 }
				);
			}

			if (method === 'DELETE') {
				files.delete(filePath);
				return new Response(JSON.stringify({ commit: {} }), { status: 200 });
			}

			return new Response('Unhandled', { status: 500 });
		};

		// Seed an old draft path so moving deletes it
		files.set('drafts/crowdsec-waf.md', { sha: 'old-sha', content: 'old' });

		const first = await syncPostToGit(publishedPost, folders, {
			previousPath: 'drafts/crowdsec-waf.md',
			actor: 'tom',
			config: testConfig,
			fetchImpl: fakeFetch
		});
		expect(first.synced).toBe(true);
		expect(first.unchanged).toBe(false);
		expect(files.has('posts/sicherheit/waf/crowdsec-waf.md')).toBe(true);
		expect(files.has('drafts/crowdsec-waf.md')).toBe(false);

		// Re-syncing identical content is a no-op (no extra PUT)
		calls.length = 0;
		const second = await syncPostToGit(publishedPost, folders, {
			actor: 'tom',
			config: testConfig,
			fetchImpl: fakeFetch
		});
		expect(second.synced).toBe(true);
		expect(second.unchanged).toBe(true);
		expect(calls.some((c) => c.method === 'PUT')).toBe(false);

		// Deleting removes remote file
		const del = await deletePostFromGit(publishedPost, folders, {
			actor: 'tom',
			config: testConfig,
			fetchImpl: fakeFetch
		});
		expect(del.synced).toBe(true);
		expect(files.has('posts/sicherheit/waf/crowdsec-waf.md')).toBe(false);
	});

	it('prunes orphaned markdown files on full sync', async () => {
		const files = new Map<string, { sha: string; content: string }>([
			['posts/veraltet.md', { sha: 'sha-old', content: 'old' }]
		]);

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
					sha: 'sha-new',
					content: Buffer.from(body.content, 'base64').toString('utf-8')
				});
				return new Response(JSON.stringify({ commit: { html_url: 'https://example.test/c' } }), { status: 200 });
			}
			if (method === 'DELETE') {
				files.delete(filePath);
				return new Response(JSON.stringify({ commit: {} }), { status: 200 });
			}
			return new Response('Unhandled', { status: 500 });
		};

		const out = await syncAllPostsToGit([publishedPost, draftPost], folders, {
			actor: 'cedric',
			config: testConfig,
			fetchImpl: fakeFetch
		});
		expect(out.syncedCount).toBe(2);
		expect(out.deletedCount).toBe(1);
		expect(out.errors).toEqual([]);
		expect([...files.keys()].sort()).toEqual([
			'drafts/wireguard-ideen.md',
			'posts/sicherheit/waf/crowdsec-waf.md'
		]);
	});

	function createMemoryStore(initialPosts: Post[] = [], initialFolders: Folder[] = []) {
		const memPosts = initialPosts.map((p) => ({ ...p }));
		const memFolders = initialFolders.map((f) => ({ ...f }));
		let nextPostId = Math.max(0, ...memPosts.map((p) => p.id)) + 1;
		let nextFolderId = Math.max(0, ...memFolders.map((f) => f.id)) + 1;
		let nextIssue = Math.max(0, ...memPosts.map((p) => p.issue_number ?? 0)) + 1;

		const store: GitPullStore = {
			listAllPosts: async () => memPosts.map((p) => ({ ...p })),
			listFolders: async () => memFolders.map((f) => ({ ...f })),
			createFolder: async (input: FolderInput) => {
				const folder: Folder = {
					id: nextFolderId++,
					name: input.name,
					slug: slugify(input.name) || 'ordner',
					parent_id: input.parent_id ?? null,
					created_at: '2026-12-06T12:00:00.000Z',
					updated_at: '2026-12-06T12:00:00.000Z'
				};
				memFolders.push(folder);
				return { ...folder };
			},
			createPost: async (input: PostInput) => {
				const isPub = input.status === 'published';
				const post: Post = {
					id: nextPostId++,
					issue_number: isPub ? nextIssue++ : null,
					slug: slugify(input.slug || input.title),
					title: input.title,
					type: input.type ?? 'beitrag',
					excerpt: input.excerpt,
					body_md: input.body_md,
					topic: input.topic || 'Netzwerk',
					tags: input.tags ?? [],
					folder_id: input.folder_id ?? null,
					cover_image: input.cover_image ?? null,
					cover_caption: input.cover_caption ?? null,
					author_name: input.author_name,
					author_handle: input.author_handle,
					status: input.status,
					reviewed_at: input.reviewed_at ?? null,
					review_interval: input.review_interval ?? null,
					license: input.license ?? 'CC-BY-SA-4.0',
					related: input.related ?? [],
					sources: input.sources ?? [],
					ai_assist: input.ai_assist ?? null,
					meta: input.meta ?? {},
					published_at: isPub ? '2026-12-06T12:00:00.000Z' : null,
					created_at: '2026-12-06T12:00:00.000Z',
					updated_at: '2026-12-06T12:00:00.000Z'
				};
				memPosts.push(post);
				return { ...post };
			},
			updatePost: async (id: number, input: Partial<PostInput>) => {
				const idx = memPosts.findIndex((p) => p.id === id);
				if (idx === -1) return null;
				const cur = memPosts[idx];
				const nextStatus = input.status ?? cur.status;
				const issueNumber =
					cur.issue_number ?? (nextStatus === 'published' ? nextIssue++ : null);
				const updated: Post = {
					...cur,
					title: input.title ?? cur.title,
					excerpt: input.excerpt ?? cur.excerpt,
					body_md: input.body_md ?? cur.body_md,
					topic: input.topic ?? cur.topic,
					folder_id: input.folder_id !== undefined ? input.folder_id : cur.folder_id,
					cover_image: input.cover_image !== undefined ? input.cover_image : cur.cover_image,
					cover_caption: input.cover_caption !== undefined ? input.cover_caption : cur.cover_caption,
					author_name: input.author_name ?? cur.author_name,
					author_handle: input.author_handle ?? cur.author_handle,
					status: nextStatus,
					issue_number: issueNumber
				};
				memPosts[idx] = updated;
				return { ...updated };
			},
			deletePost: async (id: number) => {
				const idx = memPosts.findIndex((p) => p.id === id);
				if (idx === -1) return false;
				memPosts.splice(idx, 1);
				return true;
			}
		};

		return { store, memPosts, memFolders };
	}

	function createGitHubMockFetch(files: Map<string, string>): typeof fetch {
		return async (input, init) => {
			const url = String(input);
			const method = (init?.method || 'GET').toUpperCase();
			if (method !== 'GET') return new Response('Unexpected method', { status: 405 });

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
			const content = files.get(filePath);
			if (content === undefined) return new Response('Not Found', { status: 404 });

			return new Response(
				JSON.stringify({
					sha: `sha-${filePath}`,
					encoding: 'base64',
					content: Buffer.from(content, 'utf-8').toString('base64')
				}),
				{ status: 200 }
			);
		};
	}

	it('pulls new and updated markdown posts from GitHub, creates missing folders, and keeps CMS-only drafts', async () => {
		const { store, memPosts, memFolders } = createMemoryStore([publishedPost, draftPost], folders);
		const exportedUnchanged = formatPostForGit(publishedPost, folders, 'https://nyxta.dev');
		const newGitDraft = [
			'---',
			'title: "BGP mit Cilium auf Bare-Metal"',
			'topic: "Netzwerk"',
			'folder: "Infrastruktur / Routing"',
			'excerpt: "Wie BGP-Peering ohne Metallb direkt im Cluster läuft."',
			'---',
			'',
			'## Aufbau',
			'',
			'Direktes Peering über FRR.'
		].join('\n');

		const files = new Map<string, string>([
			['posts/sicherheit/waf/crowdsec-waf.md', exportedUnchanged],
			['drafts/infrastruktur/routing/cilium-bgp.md', newGitDraft]
		]);

		const res = await pullAllPostsFromGit({
			defaultAuthorName: 'Cedric',
			defaultAuthorHandle: 'c3dn',
			siteUrl: 'https://nyxta.dev',
			config: testConfig,
			fetchImpl: createGitHubMockFetch(files),
			store
		});

		expect(res.errors).toEqual([]);
		expect(res.createdCount).toBe(1);
		expect(res.updatedCount).toBe(0);
		expect(res.unchangedCount).toBe(1);
		expect(res.deletedCount).toBe(0);
		expect(res.status.lastDirection).toBe('pull');

		// Existing CMS-only draft (`wireguard-ideen`) is untouched on manual pull
		expect(memPosts.some((p) => p.slug === 'wireguard-ideen')).toBe(true);

		const imported = memPosts.find((p) => p.slug === 'cilium-bgp');
		expect(imported).toBeDefined();
		expect(imported?.status).toBe('draft');
		expect(imported?.topic).toBe('Netzwerk');
		expect(imported?.author_name).toBe('Cedric');
		expect(memFolders.some((f) => f.name === 'Infrastruktur' && f.parent_id === null)).toBe(true);
		expect(memFolders.some((f) => f.name === 'Routing' && f.parent_id !== null)).toBe(true);
	});

	it('handles GitHub push webhook: publishes moved draft, skips cms commits, and deletes removed files safely', async () => {
		const { store, memPosts } = createMemoryStore([publishedPost, draftPost], folders);
		const movedToPublished = [
			'---',
			'title: "WireGuard Ideen (fertig)"',
			'type: "beitrag"',
			'topic: "Netzwerk"',
			'folder: "Netzwerk"',
			'author: "Tom"',
			'reviewed_at: "2026-12-06"',
			'review_interval: "12m"',
			'license: "CC-BY-SA-4.0"',
			'excerpt: "Vom Entwurf zur veröffentlichten Ausgabe."',
			'---',
			'',
			'## Tunnel',
			'',
			'Konfiguration steht.'
		].join('\n');

		const files = new Map<string, string>([['posts/wireguard-ideen.md', movedToPublished]]);
		const mockFetch = createGitHubMockFetch(files);

		// 1. CMS-originated commit is ignored without touching store or GitHub
		const ignored = await syncGitHubPushWebhook(
			{
				ref: 'refs/heads/main',
				repository: { full_name: 'Nyxta-dev/nyxta-blog-content' },
				commits: [
					{
						message: 'cms: posts/wireguard-ideen.md (cedric)',
						added: ['posts/wireguard-ideen.md'],
						removed: ['drafts/wireguard-ideen.md']
					}
				]
			},
			{ config: testConfig, fetchImpl: mockFetch, store }
		);
		expect(ignored.skipped).toBe(true);
		expect(ignored.reason).toBe('cms-originated');

		// 2. External move (`drafts/wireguard-ideen.md` -> `posts/wireguard-ideen.md`) updates existing post to published without deleting it
		const moved = await syncGitHubPushWebhook(
			{
				ref: 'refs/heads/main',
				repository: { full_name: 'Nyxta-dev/nyxta-blog-content' },
				commits: [
					{
						message: 'publish: move wireguard-ideen to posts',
						added: ['posts/wireguard-ideen.md'],
						removed: ['drafts/wireguard-ideen.md'],
						author: { name: 'Tom', username: 'tom' }
					}
				]
			},
			{ config: testConfig, fetchImpl: mockFetch, store }
		);
		expect(moved.errors).toEqual([]);
		expect(moved.updatedCount).toBe(1);
		expect(moved.deletedCount).toBe(0);
		const updatedDraft = memPosts.find((p) => p.slug === 'wireguard-ideen');
		expect(updatedDraft?.status).toBe('published');
		expect(updatedDraft?.issue_number).toBe(2);

		// 3. External deletion removes matching post only when removed path matches current DB path
		const removed = await syncGitHubPushWebhook(
			{
				ref: 'refs/heads/main',
				repository: { full_name: 'Nyxta-dev/nyxta-blog-content' },
				commits: [
					{
						message: 'chore: remove crowdsec-waf post',
						removed: ['posts/sicherheit/waf/crowdsec-waf.md']
					}
				]
			},
			{ config: testConfig, fetchImpl: mockFetch, store }
		);
		expect(removed.deletedCount).toBe(1);
		expect(memPosts.some((p) => p.slug === 'crowdsec-waf')).toBe(false);
	});
});
