import {
	createFolder as dbCreateFolder,
	createPost as dbCreatePost,
	deletePost as dbDeletePost,
	listAllPosts as dbListAllPosts,
	listFolders as dbListFolders,
	updatePost as dbUpdatePost,
	type Folder,
	type FolderInput,
	type Post,
	type PostInput
} from './db';
import { buildFolderBreadcrumb, buildFolderPathSegments } from '#lib/folders';
import { tagsEqual } from '#lib/tags';
import { slugify } from '#lib/slug';
import { formatPostAsMarkdown, getPublicSiteUrl } from './agentMarkdown';
import {
	extractPushChanges,
	isManagedGitMarkdownPath,
	parseGitMarkdownFile,
	type ParsedFolderSegment
} from './gitMarkdown';

export interface GitSyncConfig {
	repo: string;
	branch: string;
	token: string;
}

export interface GitSyncStatus {
	configured: boolean;
	webhookConfigured: boolean;
	repo: string | null;
	branch: string;
	lastSyncAt: string | null;
	lastDirection: 'push' | 'pull' | null;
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

export interface GitPullResult {
	configured: boolean;
	createdCount: number;
	updatedCount: number;
	unchangedCount: number;
	deletedCount: number;
	skipped?: boolean;
	reason?: string;
	errors: string[];
	status: GitSyncStatus;
}

export interface GitPullStore {
	listAllPosts: () => Promise<Post[]>;
	listFolders: () => Promise<Folder[]>;
	createFolder: (input: FolderInput) => Promise<Folder>;
	createPost: (input: PostInput) => Promise<Post>;
	updatePost: (id: number, input: Partial<PostInput>) => Promise<Post | null>;
	deletePost: (id: number) => Promise<boolean>;
}

const DEFAULT_PULL_STORE: GitPullStore = {
	listAllPosts: dbListAllPosts,
	listFolders: dbListFolders,
	createFolder: dbCreateFolder,
	createPost: dbCreatePost,
	updatePost: dbUpdatePost,
	deletePost: dbDeletePost
};

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/;

let lastSyncAt: string | null = null;
let lastDirection: 'push' | 'pull' | null = null;
let lastCommitUrl: string | null = null;
let lastError: string | null = null;

export function getGitWebhookSecret(): string | null {
	const secret = (process.env.GIT_SYNC_WEBHOOK_SECRET || '').trim();
	return secret || null;
}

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
		webhookConfigured: getGitWebhookSecret() !== null,
		repo: REPO_RE.test(rawRepo) ? rawRepo : null,
		branch: BRANCH_RE.test(rawBranch) ? rawBranch : 'main',
		lastSyncAt,
		lastDirection,
		lastCommitUrl,
		lastError
	};
}

export function resetGitSyncStateForTests(): void {
	lastSyncAt = null;
	lastDirection = null;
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
	fetchImpl: typeof fetch,
	throwOnError = false
): Promise<string[]> {
	const url = `https://api.github.com/repos/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`;
	const res = await fetchImpl(url, {
		method: 'GET',
		headers: githubHeaders(cfg.token),
		signal: AbortSignal.timeout(12_000)
	});
	if (res.status === 404 || res.status === 409) return [];
	if (!res.ok) {
		if (throwOnError) {
			throw new Error(`GitHub Tree GET ${res.status} für ${cfg.repo}@${cfg.branch}`);
		}
		return [];
	}
	const data = (await res.json()) as {
		tree?: Array<{ path?: string; type?: string }>;
	};
	return (data.tree ?? [])
		.filter((item) => item.type === 'blob' && typeof item.path === 'string' && isManagedGitMarkdownPath(item.path))
		.map((item) => item.path as string);
}

function recordSuccess(commitUrl: string | null, direction: 'push' | 'pull' = 'push'): void {
	lastSyncAt = new Date().toISOString();
	lastDirection = direction;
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

		recordSuccess(putRes.commitUrl, 'push');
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
		recordSuccess(null, 'push');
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
		recordSuccess(null, 'push');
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

function slugFromManagedPath(filePath: string): string {
	const segments = filePath.split('/');
	const stem = segments[segments.length - 1].replace(/\.md$/i, '');
	return slugify(stem);
}

/**
 * Deduplicates managed paths that resolve to the same slug, preferring `posts/` over `drafts/`.
 */
function prioritizeManagedPaths(paths: string[]): string[] {
	const bySlug = new Map<string, string>();
	for (const filePath of paths) {
		if (!isManagedGitMarkdownPath(filePath)) continue;
		const slug = slugFromManagedPath(filePath);
		if (!slug) continue;
		const existing = bySlug.get(slug);
		if (!existing) {
			bySlug.set(slug, filePath);
		} else if (filePath.startsWith('posts/') && existing.startsWith('drafts/')) {
			bySlug.set(slug, filePath);
		}
	}
	return [...bySlug.values()];
}

async function ensureFolderChain(
	segments: ParsedFolderSegment[],
	folders: Folder[],
	store: GitPullStore
): Promise<number | null> {
	let parentId: number | null = null;
	for (const seg of segments) {
		const existing = folders.find((f) => f.parent_id === parentId && f.slug === seg.slug);
		if (existing) {
			parentId = existing.id;
			continue;
		}
		const created = await store.createFolder({ name: seg.name, parent_id: parentId });
		folders.push(created);
		parentId = created.id;
	}
	return parentId;
}

function normalizeBodyForCompare(md: string): string {
	return md.replace(/\r\n/g, '\n').trim();
}

async function pullPathsFromGit(
	cfg: GitSyncConfig,
	upsertPaths: string[],
	removedPaths: string[],
	options: {
		defaultAuthorName?: string;
		defaultAuthorHandle?: string;
		commitUrl?: string | null;
		siteUrl?: string;
		fetchImpl?: typeof fetch;
		store?: GitPullStore;
	} = {}
): Promise<GitPullResult> {
	const fetchImpl = options.fetchImpl ?? fetch;
	const store = options.store ?? DEFAULT_PULL_STORE;
	const siteUrl = options.siteUrl ?? getPublicSiteUrl();
	const defaultAuthorName = options.defaultAuthorName?.trim() || 'Redaktion';
	const defaultAuthorHandle = options.defaultAuthorHandle?.trim() || 'git';

	const [posts, folders] = await Promise.all([store.listAllPosts(), store.listFolders()]);
	const prioritizedUpserts = prioritizeManagedPaths(upsertPaths);
	const upsertedSlugs = new Set<string>();

	let createdCount = 0;
	let updatedCount = 0;
	let unchangedCount = 0;
	let deletedCount = 0;
	const errors: string[] = [];

	for (const filePath of prioritizedUpserts) {
		try {
			const remote = await fetchRemoteFile(cfg, filePath, fetchImpl);
			if (!remote || remote.contentUtf8 === null) continue;

			const parsed = parseGitMarkdownFile(filePath, remote.contentUtf8, { siteUrl });
			upsertedSlugs.add(parsed.slug);

			const folderId = await ensureFolderChain(parsed.folderSegments, folders, store);
			const existingIdx = posts.findIndex((p) => p.slug === parsed.slug);

			if (existingIdx === -1) {
				const created = await store.createPost({
					slug: parsed.slug,
					title: parsed.title,
					excerpt: parsed.excerpt,
					body_md: parsed.body_md,
					topic: parsed.topic ?? 'Notizen',
					tags: parsed.hasTagsField ? parsed.tags : [],
					folder_id: folderId,
					cover_image: parsed.hasCoverImageField ? parsed.cover_image : null,
					cover_caption: parsed.hasCoverCaptionField ? parsed.cover_caption : null,
					author_name: parsed.author_name || defaultAuthorName,
					author_handle: parsed.author_handle || defaultAuthorHandle,
					status: parsed.status
				});
				posts.push(created);
				createdCount++;
				continue;
			}

			const existing = posts[existingIdx];
			const nextTopic = parsed.topic ?? existing.topic;
			const nextTags = parsed.hasTagsField ? parsed.tags : existing.tags;
			const nextCoverImage = parsed.hasCoverImageField ? parsed.cover_image : existing.cover_image;
			const nextCoverCaption = parsed.hasCoverCaptionField
				? parsed.cover_caption
				: existing.cover_caption;
			const nextAuthorName = parsed.author_name || existing.author_name;
			const nextAuthorHandle = parsed.author_handle || existing.author_handle;

			const isUnchanged =
				existing.title.trim() === parsed.title.trim() &&
				existing.excerpt.trim() === parsed.excerpt.trim() &&
				normalizeBodyForCompare(existing.body_md) === normalizeBodyForCompare(parsed.body_md) &&
				existing.topic.trim() === nextTopic.trim() &&
				tagsEqual(existing.tags, nextTags) &&
				existing.folder_id === folderId &&
				existing.status === parsed.status &&
				(existing.cover_image || null) === (nextCoverImage || null) &&
				(existing.cover_caption || null) === (nextCoverCaption || null) &&
				existing.author_name === nextAuthorName;

			if (isUnchanged) {
				unchangedCount++;
				continue;
			}

			const updated = await store.updatePost(existing.id, {
				title: parsed.title,
				excerpt: parsed.excerpt,
				body_md: parsed.body_md,
				topic: nextTopic,
				tags: nextTags,
				folder_id: folderId,
				cover_image: nextCoverImage,
				cover_caption: nextCoverCaption,
				author_name: nextAuthorName,
				author_handle: nextAuthorHandle,
				status: parsed.status
			});
			if (updated) {
				posts[existingIdx] = updated;
				updatedCount++;
			}
		} catch (err) {
			errors.push(recordError(err));
		}
	}

	for (const removedPath of removedPaths) {
		if (!isManagedGitMarkdownPath(removedPath)) continue;
		const slug = slugFromManagedPath(removedPath);
		if (!slug || upsertedSlugs.has(slug)) continue;

		try {
			const idx = posts.findIndex((p) => p.slug === slug);
			if (idx === -1) continue;
			const existing = posts[idx];
			if (buildGitPostPath(existing, folders) !== removedPath) continue;

			const removed = await store.deletePost(existing.id);
			if (removed) {
				posts.splice(idx, 1);
				deletedCount++;
			}
		} catch (err) {
			errors.push(recordError(err));
		}
	}

	if (errors.length === 0) {
		recordSuccess(options.commitUrl ?? null, 'pull');
	}

	return {
		configured: true,
		createdCount,
		updatedCount,
		unchangedCount,
		deletedCount,
		errors,
		status: getGitSyncStatus()
	};
}

/**
 * Pulls all managed Markdown files (`posts/` and `drafts/`) from GitHub into the CMS database.
 * Never deletes CMS-only posts to prevent accidental data loss on manual sync.
 */
export async function pullAllPostsFromGit(
	options: {
		defaultAuthorName?: string;
		defaultAuthorHandle?: string;
		siteUrl?: string;
		fetchImpl?: typeof fetch;
		config?: GitSyncConfig | null;
		store?: GitPullStore;
	} = {}
): Promise<GitPullResult> {
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return {
			configured: false,
			createdCount: 0,
			updatedCount: 0,
			unchangedCount: 0,
			deletedCount: 0,
			errors: [],
			status: getGitSyncStatus()
		};
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	try {
		const remoteFiles = await listManagedRemoteMarkdownFiles(cfg, fetchImpl, true);
		return await pullPathsFromGit(cfg, remoteFiles, [], {
			defaultAuthorName: options.defaultAuthorName,
			defaultAuthorHandle: options.defaultAuthorHandle,
			siteUrl: options.siteUrl,
			fetchImpl,
			store: options.store
		});
	} catch (err) {
		return {
			configured: true,
			createdCount: 0,
			updatedCount: 0,
			unchangedCount: 0,
			deletedCount: 0,
			errors: [recordError(err)],
			status: getGitSyncStatus()
		};
	}
}

/**
 * Processes a verified GitHub `push` webhook payload and syncs non-CMS commits into the CMS.
 */
export async function syncGitHubPushWebhook(
	payload: unknown,
	options: {
		siteUrl?: string;
		fetchImpl?: typeof fetch;
		config?: GitSyncConfig | null;
		store?: GitPullStore;
	} = {}
): Promise<GitPullResult> {
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return {
			configured: false,
			createdCount: 0,
			updatedCount: 0,
			unchangedCount: 0,
			deletedCount: 0,
			skipped: true,
			reason: 'not-configured',
			errors: [],
			status: getGitSyncStatus()
		};
	}

	const changes = extractPushChanges(payload, cfg.repo, cfg.branch);
	if (!changes.matched || changes.skippedCmsOnly) {
		return {
			configured: true,
			createdCount: 0,
			updatedCount: 0,
			unchangedCount: 0,
			deletedCount: 0,
			skipped: true,
			reason: changes.reason,
			errors: [],
			status: getGitSyncStatus()
		};
	}

	if (changes.upsertPaths.length === 0 && changes.removedPaths.length === 0) {
		return {
			configured: true,
			createdCount: 0,
			updatedCount: 0,
			unchangedCount: 0,
			deletedCount: 0,
			skipped: true,
			reason: 'no-managed-files',
			errors: [],
			status: getGitSyncStatus()
		};
	}

	return await pullPathsFromGit(cfg, changes.upsertPaths, changes.removedPaths, {
		defaultAuthorName: changes.commitAuthorName,
		defaultAuthorHandle: changes.commitAuthorHandle,
		commitUrl: changes.headCommitUrl,
		siteUrl: options.siteUrl,
		fetchImpl: options.fetchImpl,
		store: options.store
	});
}
