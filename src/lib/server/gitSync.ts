import type { Folder, Post } from './db';
import { buildFolderBreadcrumb, buildFolderPathSegments } from '#lib/folders';
import { formatPostAsMarkdown, getPublicSiteUrl } from './agentMarkdown';

export interface GitSyncConfig {
	repo: string;
	branch: string;
	token: string;
}

export interface GitSyncStatus {
	configured: boolean;
	repo: string | null;
	branch: string;
	lastSyncAt: string | null;
	lastCommitUrl: string | null;
	lastError: string | null;
}

export interface GitSyncResult {
	synced: boolean;
	skipped: boolean;
	unchanged?: boolean;
	path: string;
	commitUrl?: string | null;
	error?: string | null;
}

export interface GitSyncAllResult {
	configured: boolean;
	syncedCount: number;
	unchangedCount: number;
	deletedCount: number;
	errors: string[];
	status: GitSyncStatus;
}

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/;

let lastSyncAt: string | null = null;
let lastCommitUrl: string | null = null;
let lastError: string | null = null;

export function getGitSyncConfig(): GitSyncConfig | null {
	const repo = (process.env.GIT_SYNC_REPO || '').trim();
	const token = (process.env.GIT_SYNC_TOKEN || '').trim();
	const branch = (process.env.GIT_SYNC_BRANCH || 'main').trim();
	if (!repo || !token) return null;
	if (!REPO_RE.test(repo) || !BRANCH_RE.test(branch)) return null;
	return { repo, branch, token };
}

export function getGitSyncStatus(): GitSyncStatus {
	const rawRepo = (process.env.GIT_SYNC_REPO || '').trim();
	const rawBranch = (process.env.GIT_SYNC_BRANCH || 'main').trim() || 'main';
	const cfg = getGitSyncConfig();
	return {
		configured: cfg !== null,
		repo: REPO_RE.test(rawRepo) ? rawRepo : null,
		branch: BRANCH_RE.test(rawBranch) ? rawBranch : 'main',
		lastSyncAt,
		lastCommitUrl,
		lastError
	};
}

export function resetGitSyncStateForTests(): void {
	lastSyncAt = null;
	lastCommitUrl = null;
	lastError = null;
}

export function buildGitPostPath(post: Post, folders: Folder[]): string {
	const root = post.status === 'published' ? 'posts' : 'drafts';
	const folderSegments = buildFolderPathSegments(post.folder_id, folders);
	const safeSlug = post.slug.replace(/[^a-z0-9-]/g, '') || `post-${post.id}`;
	return [root, ...folderSegments, `${safeSlug}.md`].join('/');
}

export function formatPostForGit(
	post: Post,
	folders: Folder[],
	siteUrl = getPublicSiteUrl()
): string {
	const folderPath = buildFolderBreadcrumb(post.folder_id, folders) || null;
	return formatPostAsMarkdown(post, siteUrl, {
		folderPath,
		includeStatus: true
	});
}

function encodeContentsPath(filePath: string): string {
	const segments = filePath.split('/').filter(Boolean);
	if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) {
		throw new Error('Ungültiger Git-Dateipfad');
	}
	return segments.map((seg) => encodeURIComponent(seg)).join('/');
}

function githubHeaders(token: string): Record<string, string> {
	return {
		Authorization: `Bearer ${token}`,
		Accept: 'application/vnd.github+json',
		'X-GitHub-Api-Version': '2022-11-28',
		'User-Agent': 'nyxta-blog-cms',
		'Content-Type': 'application/json'
	};
}

interface RemoteFileInfo {
	sha: string;
	contentUtf8: string | null;
}

async function fetchRemoteFile(
	cfg: GitSyncConfig,
	filePath: string,
	fetchImpl: typeof fetch
): Promise<RemoteFileInfo | null> {
	const url = `https://api.github.com/repos/${cfg.repo}/contents/${encodeContentsPath(filePath)}?ref=${encodeURIComponent(cfg.branch)}`;
	const res = await fetchImpl(url, {
		method: 'GET',
		headers: githubHeaders(cfg.token),
		signal: AbortSignal.timeout(12_000)
	});
	if (res.status === 404) return null;
	if (!res.ok) {
		throw new Error(`GitHub GET ${res.status} für ${filePath}`);
	}
	const data = (await res.json()) as { sha?: string; content?: string; encoding?: string };
	if (!data.sha) return null;
	let contentUtf8: string | null = null;
	if (typeof data.content === 'string' && data.encoding === 'base64') {
		contentUtf8 = Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf-8');
	}
	return { sha: data.sha, contentUtf8 };
}

async function putRemoteFile(
	cfg: GitSyncConfig,
	filePath: string,
	contentUtf8: string,
	message: string,
	fetchImpl: typeof fetch
): Promise<{ unchanged: boolean; commitUrl: string | null }> {
	const existing = await fetchRemoteFile(cfg, filePath, fetchImpl);
	if (existing && existing.contentUtf8 === contentUtf8) {
		return { unchanged: true, commitUrl: null };
	}

	const url = `https://api.github.com/repos/${cfg.repo}/contents/${encodeContentsPath(filePath)}`;
	const payload: Record<string, unknown> = {
		message,
		content: Buffer.from(contentUtf8, 'utf-8').toString('base64'),
		branch: cfg.branch
	};
	if (existing?.sha) {
		payload.sha = existing.sha;
	}

	const res = await fetchImpl(url, {
		method: 'PUT',
		headers: githubHeaders(cfg.token),
		body: JSON.stringify(payload),
		signal: AbortSignal.timeout(12_000)
	});
	if (!res.ok) {
		throw new Error(`GitHub PUT ${res.status} für ${filePath}`);
	}
	const out = (await res.json().catch(() => ({}))) as {
		commit?: { html_url?: string };
	};
	return { unchanged: false, commitUrl: out.commit?.html_url ?? null };
}

async function deleteRemoteFile(
	cfg: GitSyncConfig,
	filePath: string,
	message: string,
	fetchImpl: typeof fetch
): Promise<boolean> {
	const existing = await fetchRemoteFile(cfg, filePath, fetchImpl);
	if (!existing) return false;

	const url = `https://api.github.com/repos/${cfg.repo}/contents/${encodeContentsPath(filePath)}`;
	const res = await fetchImpl(url, {
		method: 'DELETE',
		headers: githubHeaders(cfg.token),
		body: JSON.stringify({
			message,
			sha: existing.sha,
			branch: cfg.branch
		}),
		signal: AbortSignal.timeout(12_000)
	});
	if (!res.ok && res.status !== 404) {
		throw new Error(`GitHub DELETE ${res.status} für ${filePath}`);
	}
	return true;
}

async function listManagedRemoteMarkdownFiles(
	cfg: GitSyncConfig,
	fetchImpl: typeof fetch
): Promise<string[]> {
	const url = `https://api.github.com/repos/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`;
	const res = await fetchImpl(url, {
		method: 'GET',
		headers: githubHeaders(cfg.token),
		signal: AbortSignal.timeout(12_000)
	});
	if (!res.ok) return [];
	const data = (await res.json()) as {
		tree?: Array<{ path?: string; type?: string }>;
	};
	return (data.tree ?? [])
		.filter(
			(item) =>
				item.type === 'blob' &&
				typeof item.path === 'string' &&
				(item.path.startsWith('posts/') || item.path.startsWith('drafts/')) &&
				item.path.endsWith('.md')
		)
		.map((item) => item.path as string);
}

function recordSuccess(commitUrl: string | null): void {
	lastSyncAt = new Date().toISOString();
	if (commitUrl) lastCommitUrl = commitUrl;
	lastError = null;
}

function recordError(err: unknown): string {
	const msg = err instanceof Error ? err.message : 'Git-Sync fehlgeschlagen';
	lastError = msg;
	return msg;
}

export async function syncPostToGit(
	post: Post,
	folders: Folder[],
	options: {
		previousPath?: string | null;
		actor?: string;
		fetchImpl?: typeof fetch;
		config?: GitSyncConfig | null;
	} = {}
): Promise<GitSyncResult> {
	const nextPath = buildGitPostPath(post, folders);
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return { synced: false, skipped: true, path: nextPath };
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const actor = (options.actor || post.author_handle || 'cms').replace(/[\r\n]/g, ' ').trim();
	const content = formatPostForGit(post, folders);

	try {
		const putRes = await putRemoteFile(
			cfg,
			nextPath,
			content,
			`cms: ${nextPath} (${actor})`,
			fetchImpl
		);

		if (options.previousPath && options.previousPath !== nextPath) {
			await deleteRemoteFile(
				cfg,
				options.previousPath,
				`cms: move ${options.previousPath} -> ${nextPath} (${actor})`,
				fetchImpl
			);
		}

		recordSuccess(putRes.commitUrl);
		return {
			synced: true,
			skipped: false,
			unchanged: putRes.unchanged,
			path: nextPath,
			commitUrl: putRes.commitUrl
		};
	} catch (err) {
		const errorMsg = recordError(err);
		return { synced: false, skipped: false, path: nextPath, error: errorMsg };
	}
}

export async function deletePostFromGit(
	post: Post,
	folders: Folder[],
	options: {
		actor?: string;
		fetchImpl?: typeof fetch;
		config?: GitSyncConfig | null;
	} = {}
): Promise<GitSyncResult> {
	const targetPath = buildGitPostPath(post, folders);
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return { synced: false, skipped: true, path: targetPath };
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const actor = (options.actor || post.author_handle || 'cms').replace(/[\r\n]/g, ' ').trim();

	try {
		await deleteRemoteFile(cfg, targetPath, `cms: delete ${targetPath} (${actor})`, fetchImpl);
		recordSuccess(null);
		return { synced: true, skipped: false, path: targetPath };
	} catch (err) {
		const errorMsg = recordError(err);
		return { synced: false, skipped: false, path: targetPath, error: errorMsg };
	}
}

export async function syncAllPostsToGit(
	posts: Post[],
	folders: Folder[],
	options: {
		actor?: string;
		fetchImpl?: typeof fetch;
		config?: GitSyncConfig | null;
		pruneOrphans?: boolean;
	} = {}
): Promise<GitSyncAllResult> {
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return {
			configured: false,
			syncedCount: 0,
			unchangedCount: 0,
			deletedCount: 0,
			errors: [],
			status: getGitSyncStatus()
		};
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const actor = (options.actor || 'cms').replace(/[\r\n]/g, ' ').trim();
	const expectedPaths = new Set<string>();
	let syncedCount = 0;
	let unchangedCount = 0;
	let deletedCount = 0;
	const errors: string[] = [];

	for (const post of posts) {
		const expected = buildGitPostPath(post, folders);
		expectedPaths.add(expected);
		const res = await syncPostToGit(post, folders, { actor, fetchImpl, config: cfg });
		if (res.error) {
			errors.push(res.error);
		} else if (res.unchanged) {
			unchangedCount++;
		} else if (res.synced) {
			syncedCount++;
		}
	}

	if (options.pruneOrphans !== false && errors.length === 0) {
		try {
			const remoteFiles = await listManagedRemoteMarkdownFiles(cfg, fetchImpl);
			for (const remotePath of remoteFiles) {
				if (!expectedPaths.has(remotePath)) {
					const removed = await deleteRemoteFile(
						cfg,
						remotePath,
						`cms: prune ${remotePath} (${actor})`,
						fetchImpl
					);
					if (removed) deletedCount++;
				}
			}
		} catch (err) {
			errors.push(recordError(err));
		}
	}

	if (errors.length === 0) {
		lastSyncAt = new Date().toISOString();
		lastError = null;
	}

	return {
		configured: true,
		syncedCount,
		unchangedCount,
		deletedCount,
		errors,
		status: getGitSyncStatus()
	};
}
