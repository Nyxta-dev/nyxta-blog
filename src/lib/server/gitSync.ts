import {
	clearContentForRebuild as dbClearContentForRebuild,
	createCmsTemplate as dbCreateCmsTemplate,
	createFolder as dbCreateFolder,
	createPost as dbCreatePost,
	deleteCmsTemplate as dbDeleteCmsTemplate,
	deletePost as dbDeletePost,
	deleteRepoAsset as dbDeleteRepoAsset,
	discardPostDraftRevision as dbDiscardPostDraftRevision,
	listAllPosts as dbListAllPosts,
	listCmsTemplates as dbListCmsTemplates,
	listConfiguredTopics as dbListConfiguredTopics,
	listFolders as dbListFolders,
	listSectionSettings as dbListSectionSettings,
	replaceSectionSettingsFromGit as dbReplaceSectionSettingsFromGit,
	replaceTopicsFromGit as dbReplaceTopicsFromGit,
	savePostDraftRevision as dbSavePostDraftRevision,
	saveRepoAsset as dbSaveRepoAsset,
	seedDefaultCmsTemplatesIfEmpty as dbSeedDefaultCmsTemplatesIfEmpty,
	updateCmsTemplate as dbUpdateCmsTemplate,
	updatePost as dbUpdatePost,
	type Folder,
	type FolderInput,
	type Post,
	type PostDraftRevision,
	type PostInput,
	type TopicRecord
} from './db';
import { buildFolderBreadcrumb, buildFolderPathSegments } from '#lib/folders';
import { tagsEqual } from '#lib/tags';
import { slugify } from '#lib/slug';
import {
	CONTENT_TYPES,
	DEFAULT_TOPICS,
	applyDraftRevisionToPost,
	defaultSectionVisibilityMap,
	draftRevisionMatchesLive,
	formatValidationIssue,
	hasUpdateDraft,
	validateContentRecord,
	type CmsTemplateInput,
	type CmsTemplateRecord,
	type ContentType,
	type SectionSettingRecord
} from '#lib/contentModel';
import { formatPostAsMarkdown, getPublicSiteUrl } from './agentMarkdown';
import { collectLinkWarnings } from './linking';
import { mimeTypeForDownloadFilename } from './security';
import {
	SECTIONS_CONFIG_GIT_PATH,
	TOPICS_CONFIG_GIT_PATH,
	extractPushChanges,
	formatSectionsConfigJson,
	formatTemplateForGit,
	formatTopicsConfigJson,
	isManagedGitAssetPath,
	isManagedGitMarkdownPath,
	isManagedGitTemplatePath,
	parseGitMarkdownFile,
	parseGitTemplateFile,
	parseSectionsConfigJson,
	parseTopicsConfigJson,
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
	lastDirection: 'push' | 'pull' | 'rebuild' | null;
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
	assetsSyncedCount: number;
	skipped?: boolean;
	reason?: string;
	errors: string[];
	warnings: string[];
	status: GitSyncStatus;
}

export interface GitPullStore {
	listAllPosts: () => Promise<Post[]>;
	listFolders: () => Promise<Folder[]>;
	listConfiguredTopics?: () => Promise<TopicRecord[]>;
	replaceTopicsFromGit?: (topicNames: string[]) => Promise<TopicRecord[]>;
	replaceSectionSettingsFromGit?: (
		settings: Partial<Record<ContentType, boolean>>
	) => Promise<SectionSettingRecord[]>;
	listCmsTemplates?: () => Promise<CmsTemplateRecord[]>;
	createCmsTemplate?: (input: CmsTemplateInput) => Promise<CmsTemplateRecord>;
	updateCmsTemplate?: (id: number, input: Partial<CmsTemplateInput>) => Promise<CmsTemplateRecord | null>;
	deleteCmsTemplate?: (id: number) => Promise<boolean>;
	seedDefaultCmsTemplatesIfEmpty?: () => Promise<CmsTemplateRecord[]>;
	createFolder: (input: FolderInput) => Promise<Folder>;
	createPost: (input: PostInput, options?: { fixedSlug?: boolean }) => Promise<Post>;
	updatePost: (id: number, input: Partial<PostInput>) => Promise<Post | null>;
	savePostDraftRevision?: (
		id: number,
		input: Partial<PostInput>,
		updatedBy?: string | null
	) => Promise<Post | null>;
	discardPostDraftRevision?: (id: number) => Promise<Post | null>;
	deletePost: (id: number) => Promise<boolean>;
	saveRepoAsset?: (assetPath: string, mimeType: string, data: Buffer) => Promise<void>;
	deleteRepoAsset?: (assetPath: string) => Promise<boolean>;
	clearContentForRebuild?: () => Promise<void>;
}

const DEFAULT_PULL_STORE: GitPullStore = {
	listAllPosts: dbListAllPosts,
	listFolders: dbListFolders,
	listConfiguredTopics: dbListConfiguredTopics,
	replaceTopicsFromGit: dbReplaceTopicsFromGit,
	replaceSectionSettingsFromGit: dbReplaceSectionSettingsFromGit,
	listCmsTemplates: dbListCmsTemplates,
	createCmsTemplate: dbCreateCmsTemplate,
	updateCmsTemplate: dbUpdateCmsTemplate,
	deleteCmsTemplate: dbDeleteCmsTemplate,
	seedDefaultCmsTemplatesIfEmpty: dbSeedDefaultCmsTemplatesIfEmpty,
	createFolder: dbCreateFolder,
	createPost: dbCreatePost,
	updatePost: dbUpdatePost,
	savePostDraftRevision: dbSavePostDraftRevision,
	discardPostDraftRevision: dbDiscardPostDraftRevision,
	deletePost: dbDeletePost,
	saveRepoAsset: dbSaveRepoAsset,
	deleteRepoAsset: dbDeleteRepoAsset,
	clearContentForRebuild: dbClearContentForRebuild
};

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/;

let lastSyncAt: string | null = null;
let lastDirection: 'push' | 'pull' | 'rebuild' | null = null;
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

export function buildGitDraftRevisionPath(post: Post, folders: Folder[]): string | null {
	if (!hasUpdateDraft(post)) return null;
	const folderSegments = buildFolderPathSegments(post.draft_revision.folder_id, folders);
	const safeSlug = post.slug.replace(/[^a-z0-9-]/g, '') || `post-${post.id}`;
	return ['drafts', ...folderSegments, `${safeSlug}.md`].join('/');
}

export function formatPostForGit(
	post: Post,
	folders: Folder[],
	siteUrl = getPublicSiteUrl()
): string {
	const folderPath = buildFolderBreadcrumb(post.folder_id, folders) || null;
	return formatPostAsMarkdown(post, siteUrl, {
		folderPath,
		includeStatus: true,
		includeOldSlugs: true
	});
}

export function formatDraftRevisionForGit(
	post: Post,
	folders: Folder[],
	siteUrl = getPublicSiteUrl()
): string | null {
	if (!hasUpdateDraft(post)) return null;
	const draftPost: Post = {
		...applyDraftRevisionToPost(post),
		status: 'draft'
	};
	return formatPostForGit(draftPost, folders, siteUrl);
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
	contentBuffer: Buffer | null;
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
	let contentBuffer: Buffer | null = null;
	if (typeof data.content === 'string' && data.encoding === 'base64') {
		contentBuffer = Buffer.from(data.content.replace(/\n/g, ''), 'base64');
		contentUtf8 = contentBuffer.toString('utf-8');
	}
	return { sha: data.sha, contentUtf8, contentBuffer };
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

interface RemoteTreeInventory {
	markdownPaths: string[];
	assetPaths: string[];
	templatePaths: string[];
	hasTopicsConfig: boolean;
	hasSectionsConfig: boolean;
}

async function listManagedRemoteTree(
	cfg: GitSyncConfig,
	fetchImpl: typeof fetch,
	throwOnError = false
): Promise<RemoteTreeInventory> {
	const url = `https://api.github.com/repos/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`;
	const res = await fetchImpl(url, {
		method: 'GET',
		headers: githubHeaders(cfg.token),
		signal: AbortSignal.timeout(12_000)
	});
	if (res.status === 404 || res.status === 409) {
		return {
			markdownPaths: [],
			assetPaths: [],
			templatePaths: [],
			hasTopicsConfig: false,
			hasSectionsConfig: false
		};
	}
	if (!res.ok) {
		if (throwOnError) {
			throw new Error(`GitHub Tree GET ${res.status} für ${cfg.repo}@${cfg.branch}`);
		}
		return {
			markdownPaths: [],
			assetPaths: [],
			templatePaths: [],
			hasTopicsConfig: false,
			hasSectionsConfig: false
		};
	}
	const data = (await res.json()) as {
		tree?: Array<{ path?: string; type?: string }>;
	};
	const markdownPaths: string[] = [];
	const assetPaths: string[] = [];
	const templatePaths: string[] = [];
	let hasTopicsConfig = false;
	let hasSectionsConfig = false;
	for (const item of data.tree ?? []) {
		if (item.type !== 'blob' || typeof item.path !== 'string') continue;
		if (item.path === TOPICS_CONFIG_GIT_PATH) {
			hasTopicsConfig = true;
		} else if (item.path === SECTIONS_CONFIG_GIT_PATH) {
			hasSectionsConfig = true;
		} else if (isManagedGitMarkdownPath(item.path)) {
			markdownPaths.push(item.path);
		} else if (isManagedGitAssetPath(item.path)) {
			assetPaths.push(item.path);
		} else if (isManagedGitTemplatePath(item.path)) {
			templatePaths.push(item.path);
		}
	}
	return { markdownPaths, assetPaths, templatePaths, hasTopicsConfig, hasSectionsConfig };
}

function recordSuccess(
	commitUrl: string | null,
	direction: 'push' | 'pull' | 'rebuild' = 'push'
): void {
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

export async function syncTopicsToGit(
	topics: TopicRecord[],
	options: {
		actor?: string;
		fetchImpl?: typeof fetch;
		config?: GitSyncConfig | null;
	} = {}
): Promise<GitSyncResult> {
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return { synced: false, skipped: true, path: TOPICS_CONFIG_GIT_PATH };
	}
	const fetchImpl = options.fetchImpl ?? fetch;
	const actor = (options.actor || 'cms').replace(/[\r\n]/g, ' ').trim();
	const content = formatTopicsConfigJson(topics.map((t) => t.name));

	try {
		const putRes = await putRemoteFile(
			cfg,
			TOPICS_CONFIG_GIT_PATH,
			content,
			`cms: update ${TOPICS_CONFIG_GIT_PATH} (${actor})`,
			fetchImpl
		);
		recordSuccess(putRes.commitUrl, 'push');
		return {
			synced: true,
			skipped: false,
			unchanged: putRes.unchanged,
			path: TOPICS_CONFIG_GIT_PATH,
			commitUrl: putRes.commitUrl
		};
	} catch (err) {
		const errorMsg = recordError(err);
		return { synced: false, skipped: false, path: TOPICS_CONFIG_GIT_PATH, error: errorMsg };
	}
}

export async function syncSectionSettingsToGit(
	settings: SectionSettingRecord[],
	options: {
		actor?: string;
		fetchImpl?: typeof fetch;
		config?: GitSyncConfig | null;
	} = {}
): Promise<GitSyncResult> {
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return { synced: false, skipped: true, path: SECTIONS_CONFIG_GIT_PATH };
	}
	const fetchImpl = options.fetchImpl ?? fetch;
	const actor = (options.actor || 'cms').replace(/[\r\n]/g, ' ').trim();
	const map = defaultSectionVisibilityMap();
	for (const s of settings) {
		map[s.type] = s.visible;
	}
	const content = formatSectionsConfigJson(map);

	try {
		const putRes = await putRemoteFile(
			cfg,
			SECTIONS_CONFIG_GIT_PATH,
			content,
			`cms: update ${SECTIONS_CONFIG_GIT_PATH} (${actor})`,
			fetchImpl
		);
		recordSuccess(putRes.commitUrl, 'push');
		return {
			synced: true,
			skipped: false,
			unchanged: putRes.unchanged,
			path: SECTIONS_CONFIG_GIT_PATH,
			commitUrl: putRes.commitUrl
		};
	} catch (err) {
		const errorMsg = recordError(err);
		return { synced: false, skipped: false, path: SECTIONS_CONFIG_GIT_PATH, error: errorMsg };
	}
}

export function buildGitTemplatePath(tpl: Pick<CmsTemplateRecord, 'id' | 'slug'>): string {
	const safeSlug = tpl.slug.replace(/[^a-z0-9-]/g, '') || `vorlage-${tpl.id}`;
	return `cms-templates/${safeSlug}.md`;
}

export async function syncTemplateToGit(
	tpl: CmsTemplateRecord,
	options: {
		previousPath?: string | null;
		actor?: string;
		fetchImpl?: typeof fetch;
		config?: GitSyncConfig | null;
	} = {}
): Promise<GitSyncResult> {
	const nextPath = buildGitTemplatePath(tpl);
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return { synced: false, skipped: true, path: nextPath };
	}
	const fetchImpl = options.fetchImpl ?? fetch;
	const actor = (options.actor || 'cms').replace(/[\r\n]/g, ' ').trim();
	const content = formatTemplateForGit(tpl);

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

export async function deleteTemplateFromGit(
	tpl: Pick<CmsTemplateRecord, 'id' | 'slug'>,
	options: {
		actor?: string;
		fetchImpl?: typeof fetch;
		config?: GitSyncConfig | null;
	} = {}
): Promise<GitSyncResult> {
	const targetPath = buildGitTemplatePath(tpl);
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return { synced: false, skipped: true, path: targetPath };
	}
	const fetchImpl = options.fetchImpl ?? fetch;
	const actor = (options.actor || 'cms').replace(/[\r\n]/g, ' ').trim();

	try {
		await deleteRemoteFile(cfg, targetPath, `cms: delete ${targetPath} (${actor})`, fetchImpl);
		recordSuccess(null, 'push');
		return { synced: true, skipped: false, path: targetPath };
	} catch (err) {
		const errorMsg = recordError(err);
		return { synced: false, skipped: false, path: targetPath, error: errorMsg };
	}
}

export async function syncPostToGit(
	post: Post,
	folders: Folder[],
	options: {
		previousPath?: string | null;
		previousDraftPath?: string | null;
		draftRevisionOnly?: boolean;
		actor?: string;
		fetchImpl?: typeof fetch;
		config?: GitSyncConfig | null;
	} = {}
): Promise<GitSyncResult> {
	const nextPath = buildGitPostPath(post, folders);
	const nextDraftPath = buildGitDraftRevisionPath(post, folders);
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return {
			synced: false,
			skipped: true,
			path: options.draftRevisionOnly ? nextDraftPath || options.previousDraftPath || nextPath : nextPath
		};
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const actor = (options.actor || post.author_handle || 'cms').replace(/[\r\n]/g, ' ').trim();

	if (options.draftRevisionOnly) {
		try {
			if (nextDraftPath) {
				const draftContent = formatDraftRevisionForGit(post, folders)!;
				const putRes = await putRemoteFile(
					cfg,
					nextDraftPath,
					draftContent,
					`cms: ${nextDraftPath} (${actor})`,
					fetchImpl
				);
				if (options.previousDraftPath && options.previousDraftPath !== nextDraftPath) {
					await deleteRemoteFile(
						cfg,
						options.previousDraftPath,
						`cms: move ${options.previousDraftPath} -> ${nextDraftPath} (${actor})`,
						fetchImpl
					);
				}
				recordSuccess(putRes.commitUrl, 'push');
				return {
					synced: true,
					skipped: false,
					unchanged: putRes.unchanged,
					path: nextDraftPath,
					commitUrl: putRes.commitUrl
				};
			}

			if (options.previousDraftPath) {
				const removed = await deleteRemoteFile(
					cfg,
					options.previousDraftPath,
					`cms: discard ${options.previousDraftPath} (${actor})`,
					fetchImpl
				);
				recordSuccess(null, 'push');
				return {
					synced: true,
					skipped: false,
					unchanged: !removed,
					path: options.previousDraftPath
				};
			}

			return { synced: true, skipped: false, unchanged: true, path: nextPath };
		} catch (err) {
			const errorMsg = recordError(err);
			return {
				synced: false,
				skipped: false,
				path: nextDraftPath || options.previousDraftPath || nextPath,
				error: errorMsg
			};
		}
	}

	const content = formatPostForGit(post, folders);

	try {
		const putRes = await putRemoteFile(
			cfg,
			nextPath,
			content,
			`cms: ${nextPath} (${actor})`,
			fetchImpl
		);

		if (
			options.previousPath &&
			options.previousPath !== nextPath &&
			options.previousPath !== nextDraftPath
		) {
			await deleteRemoteFile(
				cfg,
				options.previousPath,
				`cms: move ${options.previousPath} -> ${nextPath} (${actor})`,
				fetchImpl
			);
		}

		let draftChanged = false;
		let finalCommitUrl = putRes.commitUrl;
		if (nextDraftPath) {
			const draftContent = formatDraftRevisionForGit(post, folders)!;
			const draftRes = await putRemoteFile(
				cfg,
				nextDraftPath,
				draftContent,
				`cms: ${nextDraftPath} (${actor})`,
				fetchImpl
			);
			draftChanged = !draftRes.unchanged;
			if (draftRes.commitUrl) finalCommitUrl = draftRes.commitUrl;
			if (
				options.previousDraftPath &&
				options.previousDraftPath !== nextDraftPath &&
				options.previousDraftPath !== nextPath
			) {
				await deleteRemoteFile(
					cfg,
					options.previousDraftPath,
					`cms: move ${options.previousDraftPath} -> ${nextDraftPath} (${actor})`,
					fetchImpl
				);
			}
		} else if (options.previousDraftPath && options.previousDraftPath !== nextPath) {
			const removed = await deleteRemoteFile(
				cfg,
				options.previousDraftPath,
				`cms: publish ${options.previousDraftPath} -> ${nextPath} (${actor})`,
				fetchImpl
			);
			if (removed) draftChanged = true;
		}

		recordSuccess(finalCommitUrl, 'push');
		return {
			synced: true,
			skipped: false,
			unchanged: putRes.unchanged && !draftChanged,
			path: nextPath,
			commitUrl: finalCommitUrl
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
	const draftPath = buildGitDraftRevisionPath(post, folders);
	const cfg = options.config !== undefined ? options.config : getGitSyncConfig();
	if (!cfg) {
		return { synced: false, skipped: true, path: targetPath };
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const actor = (options.actor || post.author_handle || 'cms').replace(/[\r\n]/g, ' ').trim();

	try {
		await deleteRemoteFile(cfg, targetPath, `cms: delete ${targetPath} (${actor})`, fetchImpl);
		if (draftPath && draftPath !== targetPath) {
			await deleteRemoteFile(cfg, draftPath, `cms: delete ${draftPath} (${actor})`, fetchImpl);
		}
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
		topics?: TopicRecord[];
		sectionSettings?: SectionSettingRecord[];
		templates?: CmsTemplateRecord[];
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

	if (options.topics && options.topics.length > 0) {
		const topicRes = await syncTopicsToGit(options.topics, { actor, fetchImpl, config: cfg });
		if (topicRes.error) errors.push(topicRes.error);
	}

	if (options.sectionSettings && options.sectionSettings.length > 0) {
		const secRes = await syncSectionSettingsToGit(options.sectionSettings, {
			actor,
			fetchImpl,
			config: cfg
		});
		if (secRes.error) errors.push(secRes.error);
	}

	const expectedTemplatePaths = new Set<string>();
	if (options.templates) {
		for (const tpl of options.templates) {
			expectedTemplatePaths.add(buildGitTemplatePath(tpl));
			const tplRes = await syncTemplateToGit(tpl, { actor, fetchImpl, config: cfg });
			if (tplRes.error) errors.push(tplRes.error);
		}
	}

	for (const post of posts) {
		const expected = buildGitPostPath(post, folders);
		expectedPaths.add(expected);
		const expectedDraft = buildGitDraftRevisionPath(post, folders);
		if (expectedDraft) expectedPaths.add(expectedDraft);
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
			const inventory = await listManagedRemoteTree(cfg, fetchImpl);
			for (const remotePath of inventory.markdownPaths) {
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
			if (options.templates) {
				for (const remoteTplPath of inventory.templatePaths) {
					if (!expectedTemplatePaths.has(remoteTplPath)) {
						const removed = await deleteRemoteFile(
							cfg,
							remoteTplPath,
							`cms: prune ${remoteTplPath} (${actor})`,
							fetchImpl
						);
						if (removed) deletedCount++;
					}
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
 * Orders managed paths so `posts/` files are always processed before `drafts/` files.
 * Allows a published post (`posts/.../<slug>.md`) and its update draft (`drafts/.../<slug>.md`)
 * to coexist cleanly in the content repository.
 */
function orderManagedPathsForPull(paths: string[]): string[] {
	const publishedBySlug = new Map<string, string>();
	const draftBySlug = new Map<string, string>();
	for (const filePath of paths) {
		if (!isManagedGitMarkdownPath(filePath)) continue;
		const slug = slugFromManagedPath(filePath);
		if (!slug) continue;
		if (filePath.startsWith('posts/')) {
			publishedBySlug.set(slug, filePath);
		} else {
			draftBySlug.set(slug, filePath);
		}
	}
	return [...publishedBySlug.values(), ...draftBySlug.values()];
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

function arraysEqual(a: string[], b: string[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) return false;
	}
	return true;
}

async function pullPathsFromGit(
	cfg: GitSyncConfig,
	upsertPaths: string[],
	removedPaths: string[],
	options: {
		upsertAssetPaths?: string[];
		removedAssetPaths?: string[];
		upsertTemplatePaths?: string[];
		removedTemplatePaths?: string[];
		syncTopicsConfig?: boolean;
		syncSectionsConfig?: boolean;
		defaultAuthorName?: string;
		defaultAuthorHandle?: string;
		commitUrl?: string | null;
		siteUrl?: string;
		fetchImpl?: typeof fetch;
		store?: GitPullStore;
		direction?: 'pull' | 'rebuild';
	} = {}
): Promise<GitPullResult> {
	const fetchImpl = options.fetchImpl ?? fetch;
	const store = options.store ?? DEFAULT_PULL_STORE;
	const siteUrl = options.siteUrl ?? getPublicSiteUrl();
	const defaultAuthorName = options.defaultAuthorName?.trim() || 'Redaktion';
	const defaultAuthorHandle = options.defaultAuthorHandle?.trim() || 'git';
	const errors: string[] = [];
	const warnings: string[] = [];

	// 1. Pull topics.json and sections.json first so validator & visibility are up-to-date
	if (options.syncTopicsConfig && store.replaceTopicsFromGit) {
		try {
			const topicsFile = await fetchRemoteFile(cfg, TOPICS_CONFIG_GIT_PATH, fetchImpl);
			if (topicsFile?.contentUtf8) {
				const parsedTopics = parseTopicsConfigJson(topicsFile.contentUtf8);
				if (parsedTopics && parsedTopics.length > 0) {
					await store.replaceTopicsFromGit(parsedTopics);
				} else {
					warnings.push(`${TOPICS_CONFIG_GIT_PATH} (topics): Ungültiges JSON-Format, Standardthemen bleiben aktiv.`);
				}
			}
		} catch (err) {
			errors.push(recordError(err));
		}
	}

	if (options.syncSectionsConfig && store.replaceSectionSettingsFromGit) {
		try {
			const secFile = await fetchRemoteFile(cfg, SECTIONS_CONFIG_GIT_PATH, fetchImpl);
			if (secFile?.contentUtf8) {
				const parsedSections = parseSectionsConfigJson(secFile.contentUtf8);
				if (parsedSections) {
					await store.replaceSectionSettingsFromGit(parsedSections);
				} else {
					warnings.push(`${SECTIONS_CONFIG_GIT_PATH} (sections): Ungültiges JSON-Format, bestehende Bereichssichtbarkeit bleibt aktiv.`);
				}
			}
		} catch (err) {
			errors.push(recordError(err));
		}
	}

	const [posts, folders, configuredTopics] = await Promise.all([
		store.listAllPosts(),
		store.listFolders(),
		store.listConfiguredTopics ? store.listConfiguredTopics() : Promise.resolve([] as TopicRecord[])
	]);
	const validTopicNames =
		configuredTopics.length > 0 ? configuredTopics.map((t) => t.name) : [...DEFAULT_TOPICS];

	const orderedUpserts = orderManagedPathsForPull(upsertPaths);
	const upsertedPaths = new Set<string>(orderedUpserts);
	const upsertedLiveSlugs = new Set<string>();

	let createdCount = 0;
	let updatedCount = 0;
	let unchangedCount = 0;
	let deletedCount = 0;
	let assetsSyncedCount = 0;

	// 2. Sync managed Markdown files with per-file validation (invalid files do NOT block valid ones)
	for (const filePath of orderedUpserts) {
		try {
			const remote = await fetchRemoteFile(cfg, filePath, fetchImpl);
			if (!remote || remote.contentUtf8 === null) continue;

			const parsed = parseGitMarkdownFile(filePath, remote.contentUtf8, { siteUrl });

			const existingIdx = posts.findIndex((p) => p.slug === parsed.slug);
			const existing = existingIdx >= 0 ? posts[existingIdx] : null;
			const isDraftRevisionForPublished =
				filePath.startsWith('drafts/') && existing !== null && existing.status === 'published';

			const folderStr =
				parsed.folderSegments.length > 0
					? parsed.folderSegments.map((s) => s.name).join(' / ')
					: parsed.frontmatterFolder || null;

			const validation = validateContentRecord(
				{
					title: parsed.title,
					rawType: parsed.rawType,
					type: parsed.type,
					topic: parsed.topic ?? existing?.topic,
					folder: folderStr,
					author: parsed.author_name ?? existing?.author_name ?? (parsed.status === 'published' ? undefined : defaultAuthorName),
					rawStatus: parsed.rawStatus,
					status: parsed.status,
					reviewed_at: parsed.reviewed_at,
					rawReviewedAt: parsed.rawReviewedAt,
					review_interval: parsed.review_interval,
					rawReviewInterval: parsed.rawReviewInterval,
					license: parsed.explicitLicense ?? (parsed.status === 'published' ? parsed.explicitLicense : parsed.license),
					excerpt: parsed.excerpt,
					meta: parsed.meta,
					ai_assist: parsed.ai_assist,
					rawAiAssist: parsed.rawAiAssist
				},
				{
					filePath,
					validTopics: validTopicNames
				}
			);

			for (const w of validation.warnings) {
				warnings.push(formatValidationIssue(w));
			}

			if (!validation.valid) {
				for (const e of validation.errors) {
					errors.push(formatValidationIssue(e));
				}
				continue;
			}

			if (!isDraftRevisionForPublished) {
				upsertedLiveSlugs.add(parsed.slug);
			}

			const folderId = await ensureFolderChain(parsed.folderSegments, folders, store);

			if (!existing) {
				const newPost: PostInput = {
					slug: parsed.slug,
					old_slugs: parsed.old_slugs,
					title: parsed.title,
					type: parsed.type,
					excerpt: parsed.excerpt,
					body_md: parsed.body_md,
					topic: parsed.topic ?? validTopicNames[0] ?? DEFAULT_TOPICS[0],
					tags: parsed.hasTagsField ? parsed.tags : [],
					folder_id: folderId,
					cover_image: parsed.hasCoverImageField ? parsed.cover_image : null,
					cover_caption: parsed.hasCoverCaptionField ? parsed.cover_caption : null,
					author_name: parsed.author_name || defaultAuthorName,
					author_handle: parsed.author_handle || defaultAuthorHandle,
					status: parsed.status,
					reviewed_at: parsed.reviewed_at,
					review_interval: parsed.review_interval,
					license: parsed.license,
					related: parsed.related,
					sources: parsed.sources,
					ai_assist: parsed.ai_assist,
					meta: parsed.meta
				};
				const created = await store.createPost(newPost, { fixedSlug: true });
				posts.push(created);
				createdCount++;
				continue;
			}

			if (isDraftRevisionForPublished) {
				const base = existing.draft_revision ?? existing;
				const nextTopic = parsed.topic ?? base.topic;
				const nextTags = parsed.hasTagsField ? parsed.tags : base.tags;
				const nextCoverImage = parsed.hasCoverImageField ? parsed.cover_image : base.cover_image;
				const nextCoverCaption = parsed.hasCoverCaptionField
					? parsed.cover_caption
					: base.cover_caption;
				const nextRelated = parsed.hasRelatedField ? parsed.related : base.related;
				const nextSources = parsed.hasSourcesField ? parsed.sources : base.sources;

				const candidateDraft: PostDraftRevision = {
					slug: parsed.slug,
					title: parsed.title,
					type: parsed.type,
					excerpt: parsed.excerpt,
					body_md: parsed.body_md,
					topic: nextTopic,
					tags: nextTags,
					folder_id: folderId,
					cover_image: nextCoverImage,
					cover_caption: nextCoverCaption,
					reviewed_at: parsed.reviewed_at,
					review_interval: parsed.review_interval,
					license: parsed.license,
					related: nextRelated,
					sources: nextSources,
					ai_assist: parsed.ai_assist,
					meta: parsed.meta,
					updated_at: new Date().toISOString(),
					updated_by: parsed.author_handle || defaultAuthorHandle
				};

				const alreadySameAsCurrentDraft =
					existing.draft_revision !== null &&
					existing.draft_revision !== undefined &&
					draftRevisionMatchesLive(existing.draft_revision, candidateDraft);
				const matchesLiveWithNoDraft =
					!existing.draft_revision && draftRevisionMatchesLive(existing, candidateDraft);

				if (alreadySameAsCurrentDraft || matchesLiveWithNoDraft) {
					unchangedCount++;
					continue;
				}

				const updated = store.savePostDraftRevision
					? await store.savePostDraftRevision(
							existing.id,
							{
								slug: candidateDraft.slug,
								title: candidateDraft.title,
								type: candidateDraft.type,
								excerpt: candidateDraft.excerpt,
								body_md: candidateDraft.body_md,
								topic: candidateDraft.topic,
								tags: candidateDraft.tags,
								folder_id: candidateDraft.folder_id,
								cover_image: candidateDraft.cover_image,
								cover_caption: candidateDraft.cover_caption,
								reviewed_at: candidateDraft.reviewed_at,
								review_interval: candidateDraft.review_interval,
								license: candidateDraft.license,
								related: candidateDraft.related,
								sources: candidateDraft.sources,
								ai_assist: candidateDraft.ai_assist,
								meta: candidateDraft.meta
							},
							candidateDraft.updated_by
						)
					: await store.updatePost(existing.id, {
							draft_revision: draftRevisionMatchesLive(existing, candidateDraft)
								? null
								: candidateDraft
						});
				if (updated) {
					posts[existingIdx] = updated;
					updatedCount++;
				}
				continue;
			}

			const nextTopic = parsed.topic ?? existing.topic;
			const nextTags = parsed.hasTagsField ? parsed.tags : existing.tags;
			const nextCoverImage = parsed.hasCoverImageField ? parsed.cover_image : existing.cover_image;
			const nextCoverCaption = parsed.hasCoverCaptionField
				? parsed.cover_caption
				: existing.cover_caption;
			const nextAuthorName = parsed.author_name || existing.author_name;
			const nextAuthorHandle = parsed.author_handle || existing.author_handle;
			const nextRelated = parsed.hasRelatedField ? parsed.related : existing.related;
			const nextSources = parsed.hasSourcesField ? parsed.sources : existing.sources;
			const nextOldSlugs = parsed.hasOldSlugsField ? parsed.old_slugs : (existing.old_slugs ?? []);

			const isUnchanged =
				existing.title.trim() === parsed.title.trim() &&
				existing.type === parsed.type &&
				existing.excerpt.trim() === parsed.excerpt.trim() &&
				normalizeBodyForCompare(existing.body_md) === normalizeBodyForCompare(parsed.body_md) &&
				existing.topic.trim() === nextTopic.trim() &&
				tagsEqual(existing.tags, nextTags) &&
				existing.folder_id === folderId &&
				existing.status === parsed.status &&
				(existing.cover_image || null) === (nextCoverImage || null) &&
				(existing.cover_caption || null) === (nextCoverCaption || null) &&
				existing.author_name === nextAuthorName &&
				(existing.reviewed_at || null) === (parsed.reviewed_at || null) &&
				(existing.review_interval || null) === (parsed.review_interval || null) &&
				existing.license === parsed.license &&
				arraysEqual(existing.related, nextRelated) &&
				arraysEqual(existing.sources, nextSources) &&
				arraysEqual(existing.old_slugs ?? [], nextOldSlugs) &&
				(existing.ai_assist || null) === (parsed.ai_assist || null) &&
				JSON.stringify(existing.meta) === JSON.stringify(parsed.meta);

			if (isUnchanged) {
				unchangedCount++;
				continue;
			}

			const updated = await store.updatePost(existing.id, {
				title: parsed.title,
				type: parsed.type,
				excerpt: parsed.excerpt,
				body_md: parsed.body_md,
				topic: nextTopic,
				tags: nextTags,
				folder_id: folderId,
				cover_image: nextCoverImage,
				cover_caption: nextCoverCaption,
				author_name: nextAuthorName,
				author_handle: nextAuthorHandle,
				status: parsed.status,
				reviewed_at: parsed.reviewed_at,
				review_interval: parsed.review_interval,
				license: parsed.license,
				related: nextRelated,
				sources: nextSources,
				old_slugs: nextOldSlugs,
				ai_assist: parsed.ai_assist,
				meta: parsed.meta
			});
			if (updated) {
				posts[existingIdx] = updated;
				updatedCount++;
			}
		} catch (err) {
			errors.push(recordError(err));
		}
	}

	// 3. Process deleted Markdown files
	for (const removedPath of removedPaths) {
		if (!isManagedGitMarkdownPath(removedPath)) continue;
		if (upsertedPaths.has(removedPath)) continue;
		const slug = slugFromManagedPath(removedPath);
		if (!slug) continue;

		try {
			const idx = posts.findIndex((p) => p.slug === slug);
			if (idx === -1) continue;
			const existing = posts[idx];

			if (
				removedPath.startsWith('drafts/') &&
				existing.status === 'published' &&
				buildGitDraftRevisionPath(existing, folders) === removedPath
			) {
				const cleared = store.discardPostDraftRevision
					? await store.discardPostDraftRevision(existing.id)
					: await store.updatePost(existing.id, { draft_revision: null });
				if (cleared) {
					posts[idx] = cleared;
					updatedCount++;
				}
				continue;
			}

			if (upsertedLiveSlugs.has(slug)) continue;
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

	// 4. Sync managed repo assets (downloads/ & rules/)
	if (store.saveRepoAsset) {
		for (const assetPath of options.upsertAssetPaths ?? []) {
			if (!isManagedGitAssetPath(assetPath)) continue;
			try {
				const remote = await fetchRemoteFile(cfg, assetPath, fetchImpl);
				if (!remote?.contentBuffer) continue;
				await store.saveRepoAsset(
					assetPath,
					mimeTypeForDownloadFilename(assetPath),
					remote.contentBuffer
				);
				assetsSyncedCount++;
			} catch (err) {
				errors.push(recordError(err));
			}
		}
	}
	if (store.deleteRepoAsset) {
		for (const removedAsset of options.removedAssetPaths ?? []) {
			if (!isManagedGitAssetPath(removedAsset)) continue;
			try {
				await store.deleteRepoAsset(removedAsset);
			} catch (err) {
				errors.push(recordError(err));
			}
		}
	}

	// 4b. Sync managed CMS authoring templates (cms-templates/*.md)
	if (store.listCmsTemplates && store.createCmsTemplate && store.updateCmsTemplate) {
		const existingTemplates = await store.listCmsTemplates();
		const upsertedTemplateSlugs = new Set<string>();
		for (const tplPath of options.upsertTemplatePaths ?? []) {
			if (!isManagedGitTemplatePath(tplPath)) continue;
			try {
				const remote = await fetchRemoteFile(cfg, tplPath, fetchImpl);
				if (!remote || remote.contentUtf8 === null) continue;
				const parsedTpl = parseGitTemplateFile(tplPath, remote.contentUtf8);
				upsertedTemplateSlugs.add(parsedTpl.slug);
				const existing = existingTemplates.find((t) => t.slug === parsedTpl.slug);
				if (!existing) {
					const created = await store.createCmsTemplate(parsedTpl);
					existingTemplates.push(created);
				} else {
					await store.updateCmsTemplate(existing.id, parsedTpl);
				}
			} catch (err) {
				errors.push(recordError(err));
			}
		}
		if (store.deleteCmsTemplate) {
			for (const removedTplPath of options.removedTemplatePaths ?? []) {
				if (!isManagedGitTemplatePath(removedTplPath)) continue;
				const stemSlug = slugify(removedTplPath.split('/').pop()?.replace(/\.md$/i, '') || '');
				if (!stemSlug || upsertedTemplateSlugs.has(stemSlug)) continue;
				const existing = existingTemplates.find((t) => t.slug === stemSlug);
				if (existing) {
					await store.deleteCmsTemplate(existing.id);
				}
			}
		}
	}

	// 5. Cross-link & guide step warnings (Issues #5, #6)
	const linkWarnings = collectLinkWarnings(
		posts.map((p) => ({
			path: buildGitPostPath(p, folders),
			slug: p.slug,
			type: p.type,
			status: p.status,
			related: p.related,
			old_slugs: p.old_slugs,
			meta: p.meta
		}))
	);
	warnings.push(...linkWarnings);

	if (errors.length === 0) {
		recordSuccess(options.commitUrl ?? null, options.direction ?? 'pull');
	} else {
		lastError = errors[0];
	}

	return {
		configured: true,
		createdCount,
		updatedCount,
		unchangedCount,
		deletedCount,
		assetsSyncedCount,
		errors,
		warnings,
		status: getGitSyncStatus()
	};
}

/**
 * Pulls all managed Markdown files (`posts/` and `drafts/`), `topics.json`, and `downloads/`/`rules/`
 * from GitHub into the CMS database. Never deletes CMS-only posts to prevent accidental data loss.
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
			assetsSyncedCount: 0,
			errors: [],
			warnings: [],
			status: getGitSyncStatus()
		};
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	try {
		const inventory = await listManagedRemoteTree(cfg, fetchImpl, true);
		return await pullPathsFromGit(cfg, inventory.markdownPaths, [], {
			upsertAssetPaths: inventory.assetPaths,
			upsertTemplatePaths: inventory.templatePaths,
			syncTopicsConfig: inventory.hasTopicsConfig,
			syncSectionsConfig: inventory.hasSectionsConfig,
			defaultAuthorName: options.defaultAuthorName,
			defaultAuthorHandle: options.defaultAuthorHandle,
			siteUrl: options.siteUrl,
			fetchImpl,
			store: options.store,
			direction: 'pull'
		});
	} catch (err) {
		return {
			configured: true,
			createdCount: 0,
			updatedCount: 0,
			unchangedCount: 0,
			deletedCount: 0,
			assetsSyncedCount: 0,
			errors: [recordError(err)],
			warnings: [],
			status: getGitSyncStatus()
		};
	}
}

/**
 * Full disaster-recovery rebuild from Git as the single source of truth (Issue #13).
 * Clears all reconstructible content (posts, folders, topics, repo_assets) and rebuilds from scratch.
 */
export async function rebuildAllFromGit(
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
			assetsSyncedCount: 0,
			errors: [],
			warnings: [],
			status: getGitSyncStatus()
		};
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const store = options.store ?? DEFAULT_PULL_STORE;

	try {
		const inventory = await listManagedRemoteTree(cfg, fetchImpl, true);
		if (store.clearContentForRebuild) {
			await store.clearContentForRebuild();
		}
		if (!inventory.hasTopicsConfig && store.replaceTopicsFromGit) {
			await store.replaceTopicsFromGit([...DEFAULT_TOPICS]);
		}
		if (inventory.templatePaths.length === 0 && store.seedDefaultCmsTemplatesIfEmpty) {
			await store.seedDefaultCmsTemplatesIfEmpty();
		}
		return await pullPathsFromGit(cfg, inventory.markdownPaths, [], {
			upsertAssetPaths: inventory.assetPaths,
			upsertTemplatePaths: inventory.templatePaths,
			syncTopicsConfig: inventory.hasTopicsConfig,
			syncSectionsConfig: inventory.hasSectionsConfig,
			defaultAuthorName: options.defaultAuthorName,
			defaultAuthorHandle: options.defaultAuthorHandle,
			siteUrl: options.siteUrl,
			fetchImpl,
			store,
			direction: 'rebuild'
		});
	} catch (err) {
		return {
			configured: true,
			createdCount: 0,
			updatedCount: 0,
			unchangedCount: 0,
			deletedCount: 0,
			assetsSyncedCount: 0,
			errors: [recordError(err)],
			warnings: [],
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
			assetsSyncedCount: 0,
			skipped: true,
			reason: 'not-configured',
			errors: [],
			warnings: [],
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
			assetsSyncedCount: 0,
			skipped: true,
			reason: changes.reason,
			errors: [],
			warnings: [],
			status: getGitSyncStatus()
		};
	}

	if (
		changes.upsertPaths.length === 0 &&
		changes.removedPaths.length === 0 &&
		changes.upsertAssetPaths.length === 0 &&
		changes.removedAssetPaths.length === 0 &&
		changes.upsertTemplatePaths.length === 0 &&
		changes.removedTemplatePaths.length === 0 &&
		!changes.topicsChanged &&
		!changes.sectionsChanged
	) {
		return {
			configured: true,
			createdCount: 0,
			updatedCount: 0,
			unchangedCount: 0,
			deletedCount: 0,
			assetsSyncedCount: 0,
			skipped: true,
			reason: 'no-managed-files',
			errors: [],
			warnings: [],
			status: getGitSyncStatus()
		};
	}

	return await pullPathsFromGit(cfg, changes.upsertPaths, changes.removedPaths, {
		upsertAssetPaths: changes.upsertAssetPaths,
		removedAssetPaths: changes.removedAssetPaths,
		upsertTemplatePaths: changes.upsertTemplatePaths,
		removedTemplatePaths: changes.removedTemplatePaths,
		syncTopicsConfig: changes.topicsChanged,
		syncSectionsConfig: changes.sectionsChanged,
		defaultAuthorName: changes.commitAuthorName,
		defaultAuthorHandle: changes.commitAuthorHandle,
		commitUrl: changes.headCommitUrl,
		siteUrl: options.siteUrl,
		fetchImpl: options.fetchImpl,
		store: options.store,
		direction: 'pull'
	});
}
