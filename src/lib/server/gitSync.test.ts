import { beforeEach, describe, expect, it } from 'vitest';
import {
	buildGitPostPath,
	deletePostFromGit,
	formatPostForGit,
	resetGitSyncStateForTests,
	syncAllPostsToGit,
	syncPostToGit,
	type GitSyncConfig
} from './gitSync';
import type { Folder, Post } from './db';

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
	excerpt: 'Zweistufiger Schutz.',
	body_md: '## Setup\n\nFertig.',
	topic: 'Sicherheit',
	folder_id: 2,
	cover_image: null,
	cover_caption: null,
	author_name: 'Tom',
	author_handle: 'tom',
	status: 'published',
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
});
