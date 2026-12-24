import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import { INITIAL_SEED_POSTS } from './seed';
import {
	ALLOWED_IMAGE_MIME,
	MAX_BACKUP_RESTORE_ENTRIES,
	MAX_UPLOAD_BYTES,
	isAllowedUploadMime,
	isSafeUploadId,
	normalizeBaseMime,
	validateImageBuffer
} from './security';
import { isValidSlug, slugify } from '#lib/slug';
import { buildFolderBreadcrumb, buildFolderPathSegments, wouldCreateFolderCycle, type Folder } from '#lib/folders';
import { normalizeDrawCrop, type DrawCropRect } from '#lib/drawTypes';
import { safeLinkUrl } from '#lib/linkUrl';
import { normalizeTags } from '#lib/tags';
import {
	CONTENT_TYPES,
	DEFAULT_CMS_TEMPLATES,
	DEFAULT_TOPICS,
	defaultLicenseForType,
	defaultSectionVisibilityMap,
	draftRevisionMatchesLive,
	normalizeAiAssist,
	normalizeContentMeta,
	normalizeContentStatus,
	normalizeContentType,
	normalizeDraftRevision,
	normalizeReviewedAt,
	normalizeSectionVisibilityMap,
	normalizeSlugList,
	normalizeStringList,
	parseReviewInterval,
	type AiAssistLevel,
	type CmsTemplateInput,
	type CmsTemplateRecord,
	type ContentMeta,
	type ContentStatus,
	type ContentType,
	type PostDraftRevision,
	type SectionSettingRecord,
	type SectionVisibilityMap
} from '#lib/contentModel';

export type { Folder, PostDraftRevision };

const { Pool } = pg;

export interface TopicRecord {
	id: number;
	name: string;
	slug: string;
	sort_order: number;
	created_at: string;
	updated_at: string;
}

export interface Post {
	id: number;
	issue_number: number | null;
	slug: string;
	/** Former public slugs that redirect to this post. */
	old_slugs?: string[];
	title: string;
	type: ContentType;
	excerpt: string;
	body_md: string;
	topic: string;
	tags: string[];
	folder_id: number | null;
	cover_image: string | null;
	cover_caption: string | null;
	author_name: string;
	author_handle: string;
	status: ContentStatus;
	reviewed_at: string | null;
	review_interval: string | null;
	license: string;
	related: string[];
	sources: string[];
	ai_assist: AiAssistLevel | null;
	meta: ContentMeta;
	draft_revision?: PostDraftRevision | null;
	published_at: string | null;
	created_at: string;
	updated_at: string;
}

export interface PostInput {
	slug?: string;
	old_slugs?: string[];
	title: string;
	type?: ContentType;
	excerpt: string;
	body_md: string;
	topic: string;
	tags?: string[];
	folder_id?: number | null;
	cover_image?: string | null;
	cover_caption?: string | null;
	author_name: string;
	author_handle: string;
	status: ContentStatus;
	reviewed_at?: string | null;
	review_interval?: string | null;
	license?: string;
	related?: string[];
	sources?: string[];
	ai_assist?: AiAssistLevel | null;
	meta?: ContentMeta;
	draft_revision?: PostDraftRevision | null;
}

export interface PublishedFilter {
	type?: ContentType;
	topic?: string;
	folder?: string;
	tag?: string;
	mitre?: string;
	q?: string;
}

export interface FolderInput {
	name: string;
	parent_id?: number | null;
}

export type UploadSourceKind = 'upload' | 'draw_snapshot';
export type DrawSpace = 'private' | 'team';

export interface DrawingUploadMeta {
	source_kind?: UploadSourceKind;
	draw_drawing_id?: string | null;
	draw_drawing_name?: string | null;
	draw_space?: DrawSpace | null;
	draw_exported_at?: string | null;
	draw_crop?: DrawCropRect | null;
}

export interface DrawingUploadSummary {
	id: string;
	url: string;
	filename: string;
	source_kind: UploadSourceKind;
	draw_drawing_id: string | null;
	draw_drawing_name: string | null;
	draw_space: DrawSpace | null;
	draw_exported_at: string | null;
	draw_crop: DrawCropRect | null;
	created_at: string;
}

export interface UploadRecord {
	id: string;
	filename: string;
	mime_type: string;
	data: Buffer;
	created_by: string;
	created_at: string;
	source_kind: UploadSourceKind;
	draw_drawing_id: string | null;
	draw_drawing_name: string | null;
	draw_space: DrawSpace | null;
	draw_exported_at: string | null;
	draw_crop: DrawCropRect | null;
}

export interface UploadBackupEntry {
	id: string;
	filename: string;
	mime_type: string;
	data_base64: string;
	created_by: string;
	created_at: string;
	source_kind: UploadSourceKind;
	draw_drawing_id: string | null;
	draw_drawing_name: string | null;
	draw_space: DrawSpace | null;
	draw_exported_at: string | null;
	draw_crop: DrawCropRect | null;
}

export interface RepoAssetRecord {
	path: string;
	mime_type: string;
	data: Buffer;
	updated_at: string;
}

export interface SessionRecord {
	id: string;
	author_name: string;
	author_handle: string;
	author_email: string;
	auth_source: 'oidc' | 'local';
	expires_at: string;
}

export type ApiTokenScope = 'comments' | 'content';

export interface ApiTokenRecord {
	id: string;
	/** `content` additionally allows glossary, link, topic and tag changes. */
	scope: ApiTokenScope;
	token_hash: string;
	name: string;
	author_name: string;
	author_handle: string;
	created_at: string;
	expires_at: string;
}

export interface PostCommentReply {
	id: string;
	author_name: string;
	author_handle: string;
	body: string;
	via_connector?: boolean;
	/** Written by the model, never by a person. */
	ai?: boolean;
	/** The wording this reply proposed; the latest one is also the comment's `suggestion`. */
	suggestion?: string;
	/** Address that `suggestion` links to. */
	suggestion_url?: string;
	/** The comment's suggestion that this reply's `suggestion` took over from. */
	replaced_suggestion?: string;
	replaced_suggestion_url?: string;
	created_at: string;
}

export type PostCommentKind = 'comment' | 'spellcheck';
export type PostCommentCategory = 'rechtschreibung' | 'grammatik' | 'zeichensetzung';

export interface PostComment {
	id: string;
	post_id: number;
	quote: string;
	body: string;
	kind: PostCommentKind;
	category: PostCommentCategory | null;
	suggestion: string | null;
	/** Address that `suggestion` links to; the text may then equal the quote. */
	suggestion_url: string | null;
	author_name: string;
	author_handle: string;
	resolved: boolean;
	resolved_by: string | null;
	resolved_at: string | null;
	via_connector?: boolean;
	replies: PostCommentReply[];
	created_at: string;
	updated_at: string;
}

export interface TopicCount {
	topic: string;
	count: number;
}

export interface TagCount {
	tag: string;
	count: number;
}

export interface MitreCount {
	technique: string;
	count: number;
}

interface LocalStoreFile {
	nextPostId: number;
	nextIssueNumber: number;
	nextFolderId: number;
	nextTopicId: number;
	nextTemplateId?: number;
	topics: TopicRecord[];
	sectionSettings?: SectionVisibilityMap;
	cmsTemplates?: CmsTemplateRecord[];
	spellingWords?: string[];
	folders: Folder[];
	posts: Post[];
	uploads: Array<
		Omit<
			UploadRecord,
			| 'data'
			| 'source_kind'
			| 'draw_drawing_id'
			| 'draw_drawing_name'
			| 'draw_space'
			| 'draw_exported_at'
			| 'draw_crop'
		> & {
			data_base64: string;
			source_kind?: UploadSourceKind;
			draw_drawing_id?: string | null;
			draw_drawing_name?: string | null;
			draw_space?: DrawSpace | null;
			draw_exported_at?: string | null;
			draw_crop?: DrawCropRect | null;
		}
	>;
	repoAssets: Array<{
		path: string;
		mime_type: string;
		data_base64: string;
		updated_at: string;
	}>;
	sessions: SessionRecord[];
	apiTokens?: ApiTokenRecord[];
	comments?: PostComment[];
}

let pool: pg.Pool | null = null;
let initialized = false;
let initPromise: Promise<void> | null = null;

export function resetDbInitForTests(): void {
	initialized = false;
	initPromise = null;
}

export function getDbMode(): 'postgres' | 'local' {
	return process.env.DATABASE_URL ? 'postgres' : 'local';
}

function getLocalStorePath(): string {
	return process.env.LOCAL_DATA_PATH || path.resolve(process.cwd(), 'data', 'store.json');
}

function normalizePostRecord(raw: Partial<Post>): Post {
	const type = normalizeContentType(raw.type);
	const status = normalizeContentStatus(raw.status);
	const reviewInterval = parseReviewInterval(raw.review_interval)?.normalized ?? null;
	const license = (raw.license || '').trim() || defaultLicenseForType(type);
	const basePost: Post = {
		id: Number(raw.id ?? 0),
		issue_number: raw.issue_number === null || raw.issue_number === undefined ? null : Number(raw.issue_number),
		slug: String(raw.slug ?? ''),
		title: String(raw.title ?? 'Ohne Titel'),
		type,
		excerpt: String(raw.excerpt ?? ''),
		body_md: String(raw.body_md ?? ''),
		topic: String(raw.topic ?? DEFAULT_TOPICS[0]),
		tags: normalizeTags(raw.tags),
		folder_id: typeof raw.folder_id === 'number' ? raw.folder_id : null,
		cover_image: raw.cover_image ? String(raw.cover_image) : null,
		cover_caption: raw.cover_caption ? String(raw.cover_caption) : null,
		author_name: String(raw.author_name ?? 'Redaktion'),
		author_handle: String(raw.author_handle ?? 'editor'),
		status,
		reviewed_at: normalizeReviewedAt(raw.reviewed_at),
		review_interval: reviewInterval,
		license,
		related: normalizeSlugList(raw.related),
		sources: normalizeStringList(raw.sources, 40),
		ai_assist: normalizeAiAssist(raw.ai_assist),
		meta: normalizeContentMeta(raw.meta),
		old_slugs: normalizeSlugList(raw.old_slugs),
		draft_revision: null,
		published_at: raw.published_at ? String(raw.published_at) : null,
		created_at: String(raw.created_at ?? new Date().toISOString()),
		updated_at: String(raw.updated_at ?? new Date().toISOString())
	};
	if (status === 'published' && raw.draft_revision) {
		basePost.draft_revision = normalizeDraftRevision(raw.draft_revision, basePost);
	}
	return basePost;
}

function seedDefaultTopics(now: string, existingPosts: Post[] = []): TopicRecord[] {
	const topics: TopicRecord[] = [];
	const seen = new Set<string>();
	let id = 1;
	for (const name of DEFAULT_TOPICS) {
		seen.add(name.toLowerCase());
		topics.push({
			id,
			name,
			slug: slugify(name),
			sort_order: id,
			created_at: now,
			updated_at: now
		});
		id++;
	}
	// Preserve any legacy topic already referenced by existing posts so zero data is lost
	for (const p of existingPosts) {
		const t = p.topic?.trim();
		if (!t || seen.has(t.toLowerCase())) continue;
		seen.add(t.toLowerCase());
		topics.push({
			id,
			name: t,
			slug: slugify(t) || `thema-${id}`,
			sort_order: id,
			created_at: now,
			updated_at: now
		});
		id++;
	}
	return topics;
}

function normalizeCmsTemplateRecord(raw: Partial<CmsTemplateRecord>, fallbackId = 1, now = new Date().toISOString()): CmsTemplateRecord {
	const type = normalizeContentType(raw.type);
	const name = String(raw.name ?? 'Neue Vorlage').trim() || 'Neue Vorlage';
	const rawSlug = typeof raw.slug === 'string' && raw.slug.trim() ? raw.slug.trim() : slugify(name);
	return {
		id: Number(raw.id ?? fallbackId),
		slug: isValidSlug(rawSlug) ? rawSlug : slugify(name) || `vorlage-${fallbackId}`,
		name,
		description: String(raw.description ?? ''),
		type,
		topic: String(raw.topic ?? DEFAULT_TOPICS[0]).trim() || DEFAULT_TOPICS[0],
		tags: normalizeTags(raw.tags),
		review_interval: parseReviewInterval(raw.review_interval)?.normalized ?? null,
		license: (raw.license ? String(raw.license).trim() : '') || defaultLicenseForType(type),
		meta: normalizeContentMeta(raw.meta),
		body_md: String(raw.body_md ?? ''),
		created_at: String(raw.created_at ?? now),
		updated_at: String(raw.updated_at ?? now)
	};
}

function seedDefaultCmsTemplates(now: string): CmsTemplateRecord[] {
	return DEFAULT_CMS_TEMPLATES.map((tpl, idx) =>
		normalizeCmsTemplateRecord(
			{
				id: idx + 1,
				slug: tpl.slug,
				name: tpl.name,
				description: tpl.description ?? '',
				type: tpl.type,
				topic: tpl.topic ?? DEFAULT_TOPICS[0],
				tags: tpl.tags ?? [],
				review_interval: tpl.review_interval ?? '12m',
				license: tpl.license ?? defaultLicenseForType(tpl.type),
				meta: tpl.meta ?? {},
				body_md: tpl.body_md,
				created_at: now,
				updated_at: now
			},
			idx + 1,
			now
		)
	);
}

function readLocalStore(): LocalStoreFile {
	const filePath = getLocalStorePath();
	if (!fs.existsSync(filePath)) {
		const now = new Date().toISOString();
		const shouldSeed = process.env.DISABLE_SEED !== 'true';
		const seeded: Post[] = shouldSeed
			? INITIAL_SEED_POSTS.map((p, idx) =>
					normalizePostRecord({
						id: idx + 1,
						issue_number: p.issue_number,
						slug: p.slug,
						title: p.title,
						type: p.type ?? 'beitrag',
						excerpt: p.excerpt,
						body_md: p.body_md,
						topic: p.topic,
						tags: normalizeTags(p.tags),
						folder_id: null,
						cover_image: p.cover_image,
						cover_caption: p.cover_caption,
						author_name: p.author_name,
						author_handle: p.author_handle,
						status: p.status,
						reviewed_at: p.reviewed_at ?? null,
						review_interval: p.review_interval ?? '12m',
						license: p.license ?? defaultLicenseForType(p.type ?? 'beitrag'),
						related: p.related ?? [],
						sources: p.sources ?? [],
						ai_assist: p.ai_assist ?? null,
						meta: p.meta ?? {},
						published_at: p.published_at,
						created_at: now,
						updated_at: now
					})
				)
			: [];
		const topics = seedDefaultTopics(now, seeded);
		const cmsTemplates = seedDefaultCmsTemplates(now);
		const initial: LocalStoreFile = {
			nextPostId: seeded.length + 1,
			nextIssueNumber: seeded.length + 1,
			nextFolderId: 1,
			nextTopicId: topics.length + 1,
			nextTemplateId: cmsTemplates.length + 1,
			topics,
			sectionSettings: defaultSectionVisibilityMap(),
			cmsTemplates,
			folders: [],
			posts: seeded,
			uploads: [],
			repoAssets: [],
			sessions: [],
			apiTokens: [],
			comments: []
		};
		writeLocalStore(initial);
		return initial;
	}
	const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<LocalStoreFile>;
	const folders = Array.isArray(parsed.folders) ? parsed.folders : [];
	const maxFolderId = folders.reduce((m, f) => Math.max(m, f.id), 0);
	const posts: Post[] = (parsed.posts ?? []).map((p) => normalizePostRecord(p));

	const now = new Date().toISOString();
	let topics: TopicRecord[];
	if (Array.isArray(parsed.topics) && parsed.topics.length > 0) {
		topics = parsed.topics.map((t, idx) => ({
			id: Number(t.id ?? idx + 1),
			name: String(t.name),
			slug: String(t.slug || slugify(String(t.name))),
			sort_order: Number(t.sort_order ?? idx + 1),
			created_at: String(t.created_at ?? now),
			updated_at: String(t.updated_at ?? now)
		}));
	} else {
		topics = seedDefaultTopics(now, posts);
	}
	const maxTopicId = topics.reduce((m, t) => Math.max(m, t.id), 0);
	const cmsTemplates: CmsTemplateRecord[] = Array.isArray(parsed.cmsTemplates)
		? parsed.cmsTemplates.map((tpl, idx) => normalizeCmsTemplateRecord(tpl, idx + 1, now))
		: seedDefaultCmsTemplates(now);
	const maxTemplateId = cmsTemplates.reduce((m, t) => Math.max(m, t.id), 0);

	return {
		nextPostId: parsed.nextPostId ?? posts.length + 1,
		nextIssueNumber: parsed.nextIssueNumber ?? posts.length + 1,
		nextFolderId: parsed.nextFolderId ?? maxFolderId + 1,
		nextTopicId: parsed.nextTopicId ?? maxTopicId + 1,
		nextTemplateId: parsed.nextTemplateId ?? maxTemplateId + 1,
		topics,
		sectionSettings: normalizeSectionVisibilityMap(parsed.sectionSettings),
		spellingWords: parsed.spellingWords ?? [],
		cmsTemplates,
		folders,
		posts,
		uploads: Array.isArray(parsed.uploads) ? parsed.uploads : [],
		repoAssets: Array.isArray(parsed.repoAssets) ? parsed.repoAssets : [],
		sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
		apiTokens: Array.isArray(parsed.apiTokens)
			? parsed.apiTokens.map((t) => ({ ...t, scope: normalizeApiTokenScope(t.scope) }))
			: [],
		comments: Array.isArray(parsed.comments) ? parsed.comments : []
	};
}

function writeLocalStore(data: LocalStoreFile): void {
	const filePath = getLocalStorePath();
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
	fs.renameSync(tmp, filePath);
}

function getPool(): pg.Pool {
	if (!pool) {
		pool = new Pool({
			connectionString: process.env.DATABASE_URL,
			max: 10,
			idleTimeoutMillis: 30_000,
			connectionTimeoutMillis: 10_000
		});
	}
	return pool;
}

async function ensureInitialized(): Promise<void> {
	if (initialized) return;
	if (initPromise) return initPromise;

	initPromise = (async () => {
		if (getDbMode() === 'local') {
			readLocalStore();
			initialized = true;
			return;
		}

		const db = getPool();
		await db.query(`
			CREATE TABLE IF NOT EXISTS topics (
				id SERIAL PRIMARY KEY,
				name TEXT UNIQUE NOT NULL,
				slug TEXT UNIQUE NOT NULL,
				sort_order INT NOT NULL DEFAULT 0,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			CREATE TABLE IF NOT EXISTS folders (
				id SERIAL PRIMARY KEY,
				name TEXT NOT NULL,
				slug TEXT NOT NULL,
				parent_id INT REFERENCES folders(id) ON DELETE SET NULL,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			CREATE TABLE IF NOT EXISTS posts (
				id SERIAL PRIMARY KEY,
				issue_number INT UNIQUE,
				slug TEXT UNIQUE NOT NULL,
				title TEXT NOT NULL,
				type TEXT NOT NULL DEFAULT 'beitrag',
				excerpt TEXT NOT NULL DEFAULT '',
				body_md TEXT NOT NULL DEFAULT '',
				topic TEXT NOT NULL DEFAULT 'SOC',
				tags TEXT[] NOT NULL DEFAULT '{}',
				folder_id INT REFERENCES folders(id) ON DELETE SET NULL,
				cover_image TEXT,
				cover_caption TEXT,
				author_name TEXT NOT NULL,
				author_handle TEXT NOT NULL,
				status TEXT NOT NULL DEFAULT 'draft',
				reviewed_at TEXT,
				review_interval TEXT,
				license TEXT NOT NULL DEFAULT 'CC-BY-SA-4.0',
				related TEXT[] NOT NULL DEFAULT '{}',
				sources TEXT[] NOT NULL DEFAULT '{}',
				old_slugs TEXT[] NOT NULL DEFAULT '{}',
				ai_assist TEXT,
				meta JSONB NOT NULL DEFAULT '{}'::jsonb,
				draft_revision JSONB,
				published_at TIMESTAMPTZ,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			ALTER TABLE posts ADD COLUMN IF NOT EXISTS folder_id INT REFERENCES folders(id) ON DELETE SET NULL;
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'beitrag';
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS reviewed_at TEXT;
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS review_interval TEXT;
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS license TEXT NOT NULL DEFAULT 'CC-BY-SA-4.0';
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS related TEXT[] NOT NULL DEFAULT '{}';
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS sources TEXT[] NOT NULL DEFAULT '{}';
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS old_slugs TEXT[] NOT NULL DEFAULT '{}';
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS ai_assist TEXT;
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}'::jsonb;
			ALTER TABLE posts ADD COLUMN IF NOT EXISTS draft_revision JSONB;

			ALTER TABLE posts DROP CONSTRAINT IF EXISTS posts_status_check;
			ALTER TABLE posts ADD CONSTRAINT posts_status_check CHECK (status IN ('draft', 'review', 'published'));

			CREATE TABLE IF NOT EXISTS uploads (
				id TEXT PRIMARY KEY,
				filename TEXT NOT NULL,
				mime_type TEXT NOT NULL,
				data BYTEA NOT NULL,
				created_by TEXT NOT NULL,
				source_kind TEXT NOT NULL DEFAULT 'upload',
				draw_drawing_id TEXT,
				draw_drawing_name TEXT,
				draw_space TEXT,
				draw_exported_at TIMESTAMPTZ,
				draw_crop JSONB,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			ALTER TABLE uploads ADD COLUMN IF NOT EXISTS source_kind TEXT NOT NULL DEFAULT 'upload';
			ALTER TABLE uploads ADD COLUMN IF NOT EXISTS draw_drawing_id TEXT;
			ALTER TABLE uploads ADD COLUMN IF NOT EXISTS draw_drawing_name TEXT;
			ALTER TABLE uploads ADD COLUMN IF NOT EXISTS draw_space TEXT;
			ALTER TABLE uploads ADD COLUMN IF NOT EXISTS draw_exported_at TIMESTAMPTZ;
			ALTER TABLE uploads ADD COLUMN IF NOT EXISTS draw_crop JSONB;

			CREATE TABLE IF NOT EXISTS repo_assets (
				path TEXT PRIMARY KEY,
				mime_type TEXT NOT NULL,
				data BYTEA NOT NULL,
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			CREATE TABLE IF NOT EXISTS sessions (
				id TEXT PRIMARY KEY,
				author_name TEXT NOT NULL,
				author_handle TEXT NOT NULL,
				author_email TEXT NOT NULL,
				auth_source TEXT NOT NULL,
				expires_at TIMESTAMPTZ NOT NULL
			);

			CREATE TABLE IF NOT EXISTS api_tokens (
				id TEXT PRIMARY KEY,
				token_hash TEXT UNIQUE NOT NULL,
				name TEXT NOT NULL,
				author_name TEXT NOT NULL,
				author_handle TEXT NOT NULL,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				expires_at TIMESTAMPTZ NOT NULL
			);

			CREATE TABLE IF NOT EXISTS post_comments (
				id TEXT PRIMARY KEY,
				post_id INT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
				quote TEXT NOT NULL DEFAULT '',
				body TEXT NOT NULL,
				kind TEXT NOT NULL DEFAULT 'comment',
				category TEXT,
				suggestion TEXT,
				author_name TEXT NOT NULL,
				author_handle TEXT NOT NULL,
				resolved BOOLEAN NOT NULL DEFAULT FALSE,
				resolved_by TEXT,
				resolved_at TIMESTAMPTZ,
				replies JSONB NOT NULL DEFAULT '[]'::jsonb,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			CREATE TABLE IF NOT EXISTS spelling_words (
				word TEXT PRIMARY KEY,
				added_by TEXT NOT NULL,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			CREATE TABLE IF NOT EXISTS section_settings (
				type TEXT PRIMARY KEY,
				visible BOOLEAN NOT NULL DEFAULT TRUE,
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			CREATE TABLE IF NOT EXISTS cms_templates (
				id SERIAL PRIMARY KEY,
				slug TEXT UNIQUE NOT NULL,
				name TEXT NOT NULL,
				description TEXT NOT NULL DEFAULT '',
				type TEXT NOT NULL DEFAULT 'use-case',
				topic TEXT NOT NULL DEFAULT 'Detection Engineering',
				tags TEXT[] NOT NULL DEFAULT '{}',
				review_interval TEXT,
				license TEXT NOT NULL DEFAULT 'CC-BY-SA-4.0',
				meta JSONB NOT NULL DEFAULT '{}'::jsonb,
				body_md TEXT NOT NULL DEFAULT '',
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			ALTER TABLE api_tokens ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'comments';
			ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'comment';
			ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS category TEXT;
			ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS suggestion TEXT;
			ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS suggestion_url TEXT;
			ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS via_connector BOOLEAN NOT NULL DEFAULT FALSE;

			CREATE INDEX IF NOT EXISTS idx_posts_status_pub ON posts (status, published_at DESC);
			CREATE INDEX IF NOT EXISTS idx_posts_type_status ON posts (type, status);
			CREATE INDEX IF NOT EXISTS idx_posts_folder_id ON posts (folder_id);
			CREATE INDEX IF NOT EXISTS idx_posts_tags ON posts USING GIN (tags);
			CREATE INDEX IF NOT EXISTS idx_posts_related ON posts USING GIN (related);
			CREATE INDEX IF NOT EXISTS idx_posts_meta ON posts USING GIN (meta);
			CREATE INDEX IF NOT EXISTS idx_folders_parent_id ON folders (parent_id);
			CREATE INDEX IF NOT EXISTS idx_topics_sort ON topics (sort_order ASC, id ASC);
			CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);
			CREATE INDEX IF NOT EXISTS idx_post_comments_post_id ON post_comments (post_id, created_at ASC);
		`);

		const topicCountRes = await db.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM topics');
		if (Number(topicCountRes.rows[0]?.count || '0') === 0) {
			for (let i = 0; i < DEFAULT_TOPICS.length; i++) {
				const name = DEFAULT_TOPICS[i];
				await db.query(
					`INSERT INTO topics (name, slug, sort_order) VALUES ($1, $2, $3) ON CONFLICT (name) DO NOTHING`,
					[name, slugify(name), i + 1]
				);
			}
			// Preserve any legacy topic names already stored on existing posts
			const existingTopicsRes = await db.query<{ topic: string }>('SELECT DISTINCT topic FROM posts');
			let order = DEFAULT_TOPICS.length + 1;
			for (const row of existingTopicsRes.rows) {
				const t = row.topic?.trim();
				if (!t) continue;
				await db.query(
					`INSERT INTO topics (name, slug, sort_order) VALUES ($1, $2, $3) ON CONFLICT (name) DO NOTHING`,
					[t, slugify(t) || `thema-${order}`, order]
				);
				order++;
			}
		}

		for (const type of CONTENT_TYPES) {
			await db.query(
				`INSERT INTO section_settings (type, visible) VALUES ($1, TRUE) ON CONFLICT (type) DO NOTHING`,
				[type]
			);
		}

		const tplCountRes = await db.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM cms_templates');
		if (Number(tplCountRes.rows[0]?.count || '0') === 0) {
			for (const tpl of DEFAULT_CMS_TEMPLATES) {
				await db.query(
					`INSERT INTO cms_templates (slug, name, description, type, topic, tags, review_interval, license, meta, body_md)
					 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
					 ON CONFLICT (slug) DO NOTHING`,
					[
						tpl.slug || slugify(tpl.name),
						tpl.name,
						tpl.description ?? '',
						tpl.type,
						tpl.topic ?? DEFAULT_TOPICS[0],
						normalizeTags(tpl.tags),
						tpl.review_interval ?? '12m',
						tpl.license ?? defaultLicenseForType(tpl.type),
						JSON.stringify(normalizeContentMeta(tpl.meta)),
						tpl.body_md
					]
				);
			}
		}

		const countRes = await db.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM posts');
		if (Number(countRes.rows[0]?.count || '0') === 0 && process.env.DISABLE_SEED !== 'true') {
			for (const p of INITIAL_SEED_POSTS) {
				const type = p.type ?? 'beitrag';
				await db.query(
					`INSERT INTO posts
						(issue_number, slug, title, type, excerpt, body_md, topic, tags, cover_image, cover_caption, author_name, author_handle, status, reviewed_at, review_interval, license, related, sources, ai_assist, meta, published_at)
					 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20::jsonb, $21)
					 ON CONFLICT (slug) DO NOTHING`,
					[
						p.issue_number,
						p.slug,
						p.title,
						type,
						p.excerpt,
						p.body_md,
						p.topic,
						normalizeTags(p.tags),
						p.cover_image,
						p.cover_caption,
						p.author_name,
						p.author_handle,
						p.status,
						p.reviewed_at ?? null,
						p.review_interval ?? '12m',
						p.license ?? defaultLicenseForType(type),
						p.related ?? [],
						p.sources ?? [],
						p.ai_assist ?? null,
						JSON.stringify(normalizeContentMeta(p.meta)),
						p.published_at
					]
				);
			}
		}

		initialized = true;
	})();

	try {
		await initPromise;
	} finally {
		initPromise = null;
	}
}

function mapPgTopic(row: Record<string, unknown>): TopicRecord {
	return {
		id: Number(row.id),
		name: String(row.name),
		slug: String(row.slug),
		sort_order: Number(row.sort_order ?? 0),
		created_at: new Date(String(row.created_at)).toISOString(),
		updated_at: new Date(String(row.updated_at)).toISOString()
	};
}

function mapPgFolder(row: Record<string, unknown>): Folder {
	return {
		id: Number(row.id),
		name: String(row.name),
		slug: String(row.slug),
		parent_id: row.parent_id === null || row.parent_id === undefined ? null : Number(row.parent_id),
		created_at: new Date(String(row.created_at)).toISOString(),
		updated_at: new Date(String(row.updated_at)).toISOString()
	};
}

function mapPgPost(row: Record<string, unknown>): Post {
	const type = normalizeContentType(row.type);
	const status = normalizeContentStatus(row.status);
	const post: Post = {
		id: Number(row.id),
		issue_number: row.issue_number === null || row.issue_number === undefined ? null : Number(row.issue_number),
		slug: String(row.slug),
		title: String(row.title),
		type,
		excerpt: String(row.excerpt ?? ''),
		body_md: String(row.body_md ?? ''),
		topic: String(row.topic ?? DEFAULT_TOPICS[0]),
		tags: normalizeTags(row.tags),
		folder_id: row.folder_id === null || row.folder_id === undefined ? null : Number(row.folder_id),
		cover_image: row.cover_image ? String(row.cover_image) : null,
		cover_caption: row.cover_caption ? String(row.cover_caption) : null,
		author_name: String(row.author_name),
		author_handle: String(row.author_handle),
		status,
		reviewed_at: normalizeReviewedAt(row.reviewed_at),
		review_interval: parseReviewInterval(row.review_interval)?.normalized ?? null,
		license: (row.license ? String(row.license).trim() : '') || defaultLicenseForType(type),
		related: normalizeSlugList(row.related),
		sources: normalizeStringList(row.sources, 40),
		ai_assist: normalizeAiAssist(row.ai_assist),
		meta: normalizeContentMeta(row.meta),
		old_slugs: normalizeSlugList(row.old_slugs),
		draft_revision: null,
		published_at: row.published_at ? new Date(String(row.published_at)).toISOString() : null,
		created_at: new Date(String(row.created_at)).toISOString(),
		updated_at: new Date(String(row.updated_at)).toISOString()
	};
	if (status === 'published' && row.draft_revision) {
		post.draft_revision = normalizeDraftRevision(row.draft_revision, post);
	}
	return post;
}

export async function checkDatabaseHealth(): Promise<boolean> {
	await ensureInitialized();
	if (getDbMode() === 'local') return true;
	await getPool().query('SELECT 1');
	return true;
}

// ============================================================================
// Topics (Issue #8)
// ============================================================================

export async function listConfiguredTopics(): Promise<TopicRecord[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		return [...readLocalStore().topics].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
	}
	const res = await getPool().query('SELECT * FROM topics ORDER BY sort_order ASC, id ASC');
	return res.rows.map(mapPgTopic);
}

export async function createTopic(nameRaw: string): Promise<TopicRecord> {
	await ensureInitialized();
	const name = nameRaw.trim().slice(0, 80);
	if (!name) throw new Error('Themenname darf nicht leer sein');
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		if (store.topics.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
			throw new Error(`Das Thema „${name}“ existiert bereits`);
		}
		const maxSort = store.topics.reduce((m, t) => Math.max(m, t.sort_order), 0);
		const existingSlugs = new Set(store.topics.map((t) => t.slug));
		const slug = resolveUniqueSlug(slugify(name), existingSlugs, 'thema');
		const topic: TopicRecord = {
			id: store.nextTopicId++,
			name,
			slug,
			sort_order: maxSort + 1,
			created_at: now,
			updated_at: now
		};
		store.topics.push(topic);
		writeLocalStore(store);
		return topic;
	}

	const db = getPool();
	const dup = await db.query('SELECT id FROM topics WHERE LOWER(name) = LOWER($1) LIMIT 1', [name]);
	if (dup.rows[0]) {
		throw new Error(`Das Thema „${name}“ existiert bereits`);
	}
	const slugsRes = await db.query<{ slug: string }>('SELECT slug FROM topics');
	const slug = resolveUniqueSlug(slugify(name), new Set(slugsRes.rows.map((r) => r.slug)), 'thema');
	const maxRes = await db.query<{ next_order: number }>('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order FROM topics');
	const sortOrder = Number(maxRes.rows[0]?.next_order || 1);
	const res = await db.query(
		`INSERT INTO topics (name, slug, sort_order) VALUES ($1, $2, $3) RETURNING *`,
		[name, slug, sortOrder]
	);
	return mapPgTopic(res.rows[0]);
}

export async function updateTopic(
	id: number,
	input: { name?: string; sort_order?: number }
): Promise<TopicRecord | null> {
	await ensureInitialized();
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const idx = store.topics.findIndex((t) => t.id === id);
		if (idx === -1) return null;
		const current = store.topics[idx];
		const nextName = input.name !== undefined ? input.name.trim().slice(0, 80) : current.name;
		if (!nextName) throw new Error('Themenname darf nicht leer sein');
		if (
			nextName.toLowerCase() !== current.name.toLowerCase() &&
			store.topics.some((t) => t.id !== id && t.name.toLowerCase() === nextName.toLowerCase())
		) {
			throw new Error(`Das Thema „${nextName}“ existiert bereits`);
		}
		const existingSlugs = new Set(store.topics.filter((t) => t.id !== id).map((t) => t.slug));
		const nextSlug =
			nextName !== current.name
				? resolveUniqueSlug(slugify(nextName), existingSlugs, 'thema')
				: current.slug;
		const nextOrder =
			typeof input.sort_order === 'number' && Number.isFinite(input.sort_order)
				? Math.trunc(input.sort_order)
				: current.sort_order;

		const updated: TopicRecord = {
			...current,
			name: nextName,
			slug: nextSlug,
			sort_order: nextOrder,
			updated_at: now
		};
		store.topics[idx] = updated;

		if (nextName !== current.name) {
			for (const p of store.posts) {
				if (p.topic.toLowerCase() === current.name.toLowerCase()) {
					p.topic = nextName;
					p.updated_at = now;
				}
				if (p.draft_revision && p.draft_revision.topic.toLowerCase() === current.name.toLowerCase()) {
					p.draft_revision = { ...p.draft_revision, topic: nextName };
				}
			}
		}
		writeLocalStore(store);
		return updated;
	}

	const db = getPool();
	const curRes = await db.query('SELECT * FROM topics WHERE id = $1 LIMIT 1', [id]);
	if (!curRes.rows[0]) return null;
	const current = mapPgTopic(curRes.rows[0]);
	const nextName = input.name !== undefined ? input.name.trim().slice(0, 80) : current.name;
	if (!nextName) throw new Error('Themenname darf nicht leer sein');

	if (nextName.toLowerCase() !== current.name.toLowerCase()) {
		const dup = await db.query('SELECT id FROM topics WHERE id <> $1 AND LOWER(name) = LOWER($2) LIMIT 1', [
			id,
			nextName
		]);
		if (dup.rows[0]) throw new Error(`Das Thema „${nextName}“ existiert bereits`);
	}
	const slugsRes = await db.query<{ slug: string }>('SELECT slug FROM topics WHERE id <> $1', [id]);
	const nextSlug =
		nextName !== current.name
			? resolveUniqueSlug(slugify(nextName), new Set(slugsRes.rows.map((r) => r.slug)), 'thema')
			: current.slug;
	const nextOrder =
		typeof input.sort_order === 'number' && Number.isFinite(input.sort_order)
			? Math.trunc(input.sort_order)
			: current.sort_order;

	const res = await db.query(
		`UPDATE topics SET name = $1, slug = $2, sort_order = $3, updated_at = NOW() WHERE id = $4 RETURNING *`,
		[nextName, nextSlug, nextOrder, id]
	);
	if (nextName !== current.name) {
		await db.query(`UPDATE posts SET topic = $1, updated_at = NOW() WHERE LOWER(topic) = LOWER($2)`, [
			nextName,
			current.name
		]);
	}
	return res.rows[0] ? mapPgTopic(res.rows[0]) : null;
}

export async function reorderTopics(orderedIds: number[]): Promise<TopicRecord[]> {
	await ensureInitialized();
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const orderMap = new Map<number, number>();
		orderedIds.forEach((id, idx) => orderMap.set(id, idx + 1));
		let nextOrder = orderedIds.length + 1;
		for (const t of store.topics) {
			const assigned = orderMap.get(t.id);
			t.sort_order = assigned ?? nextOrder++;
			t.updated_at = now;
		}
		store.topics.sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
		writeLocalStore(store);
		return [...store.topics];
	}

	const db = getPool();
	for (let i = 0; i < orderedIds.length; i++) {
		await db.query('UPDATE topics SET sort_order = $1, updated_at = NOW() WHERE id = $2', [
			i + 1,
			orderedIds[i]
		]);
	}
	return listConfiguredTopics();
}

export async function deleteTopic(id: number): Promise<boolean> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const target = store.topics.find((t) => t.id === id);
		if (!target) return false;
		const inUse = store.posts.some((p) => p.topic.toLowerCase() === target.name.toLowerCase());
		if (inUse) {
			throw new Error(`Thema „${target.name}“ wird noch von Inhalten verwendet und kann nicht gelöscht werden`);
		}
		store.topics = store.topics.filter((t) => t.id !== id);
		writeLocalStore(store);
		return true;
	}

	const db = getPool();
	const curRes = await db.query('SELECT * FROM topics WHERE id = $1 LIMIT 1', [id]);
	if (!curRes.rows[0]) return false;
	const target = mapPgTopic(curRes.rows[0]);
	const usedRes = await db.query<{ count: string }>(
		'SELECT COUNT(*)::text AS count FROM posts WHERE LOWER(topic) = LOWER($1)',
		[target.name]
	);
	if (Number(usedRes.rows[0]?.count || '0') > 0) {
		throw new Error(`Thema „${target.name}“ wird noch von Inhalten verwendet und kann nicht gelöscht werden`);
	}
	const res = await db.query('DELETE FROM topics WHERE id = $1', [id]);
	return (res.rowCount ?? 0) > 0;
}

export async function replaceTopicsFromGit(topicNames: string[]): Promise<TopicRecord[]> {
	await ensureInitialized();
	const cleaned: string[] = [];
	const seen = new Set<string>();
	for (const raw of topicNames) {
		const name = raw.trim().slice(0, 80);
		if (!name || seen.has(name.toLowerCase())) continue;
		seen.add(name.toLowerCase());
		cleaned.push(name);
	}
	if (cleaned.length === 0) {
		for (const d of DEFAULT_TOPICS) cleaned.push(d);
	}
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const existingByName = new Map(store.topics.map((t) => [t.name.toLowerCase(), t]));
		const nextTopics: TopicRecord[] = [];
		const usedSlugs = new Set<string>();

		for (let i = 0; i < cleaned.length; i++) {
			const name = cleaned[i];
			const existing = existingByName.get(name.toLowerCase());
			const slug = resolveUniqueSlug(slugify(name), usedSlugs, 'thema');
			usedSlugs.add(slug);
			nextTopics.push({
				id: existing ? existing.id : store.nextTopicId++,
				name,
				slug,
				sort_order: i + 1,
				created_at: existing ? existing.created_at : now,
				updated_at: now
			});
		}
		store.topics = nextTopics;
		writeLocalStore(store);
		return [...store.topics];
	}

	const db = getPool();
	const current = await listConfiguredTopics();
	const nextLower = new Set(cleaned.map((c) => c.toLowerCase()));
	const remaining: TopicRecord[] = [];
	for (const t of current) {
		if (!nextLower.has(t.name.toLowerCase())) {
			const usedRes = await db.query<{ count: string }>(
				'SELECT COUNT(*)::text AS count FROM posts WHERE LOWER(topic) = LOWER($1)',
				[t.name]
			);
			if (Number(usedRes.rows[0]?.count || '0') === 0) {
				await db.query('DELETE FROM topics WHERE id = $1', [t.id]);
				continue;
			}
		}
		remaining.push(t);
	}
	const existingByLower = new Map(remaining.map((t) => [t.name.toLowerCase(), t]));
	const usedSlugs = new Set(remaining.map((t) => t.slug));
	for (let i = 0; i < cleaned.length; i++) {
		const name = cleaned[i];
		const existing = existingByLower.get(name.toLowerCase());
		if (existing) {
			await db.query(
				`UPDATE topics SET name = $1, sort_order = $2, updated_at = NOW() WHERE id = $3`,
				[name, i + 1, existing.id]
			);
		} else {
			const slug = resolveUniqueSlug(slugify(name), usedSlugs, 'thema');
			usedSlugs.add(slug);
			await db.query(`INSERT INTO topics (name, slug, sort_order) VALUES ($1, $2, $3)`, [
				name,
				slug,
				i + 1
			]);
		}
	}
	return listConfiguredTopics();
}

// ============================================================================
// Folders
// ============================================================================

export async function listFolders(): Promise<Folder[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		return [...readLocalStore().folders].sort((a, b) =>
			a.name.localeCompare(b.name, 'de', { sensitivity: 'base' })
		);
	}
	const res = await getPool().query('SELECT * FROM folders ORDER BY LOWER(name) ASC, id ASC');
	return res.rows.map(mapPgFolder);
}

export async function getFolderById(id: number): Promise<Folder | null> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		return readLocalStore().folders.find((f) => f.id === id) ?? null;
	}
	const res = await getPool().query('SELECT * FROM folders WHERE id = $1 LIMIT 1', [id]);
	return res.rows[0] ? mapPgFolder(res.rows[0]) : null;
}

function resolveUniqueSlug(baseSlug: string, existingSlugs: Set<string>, fallbackPrefix = 'beitrag'): string {
	const candidate = isValidSlug(baseSlug) ? baseSlug : slugify(baseSlug) || `${fallbackPrefix}-${Date.now()}`;
	if (!existingSlugs.has(candidate)) return candidate;
	let suffix = 2;
	while (existingSlugs.has(`${candidate}-${suffix}`)) suffix++;
	return `${candidate}-${suffix}`;
}

export async function createFolder(input: FolderInput): Promise<Folder> {
	await ensureInitialized();
	const name = input.name.trim().slice(0, 80);
	if (!name) throw new Error('Ordnername darf nicht leer sein');
	const parentId = typeof input.parent_id === 'number' && input.parent_id > 0 ? input.parent_id : null;
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		if (parentId !== null && !store.folders.some((f) => f.id === parentId)) {
			throw new Error('Übergeordneter Ordner nicht gefunden');
		}
		const siblingSlugs = new Set(
			store.folders.filter((f) => f.parent_id === parentId).map((f) => f.slug)
		);
		const slug = resolveUniqueSlug(slugify(name), siblingSlugs, 'ordner');
		const folder: Folder = {
			id: store.nextFolderId++,
			name,
			slug,
			parent_id: parentId,
			created_at: now,
			updated_at: now
		};
		store.folders.push(folder);
		writeLocalStore(store);
		return folder;
	}

	const db = getPool();
	if (parentId !== null) {
		const parentRes = await db.query('SELECT id FROM folders WHERE id = $1 LIMIT 1', [parentId]);
		if (!parentRes.rows[0]) throw new Error('Übergeordneter Ordner nicht gefunden');
	}
	const siblingRes =
		parentId === null
			? await db.query<{ slug: string }>('SELECT slug FROM folders WHERE parent_id IS NULL')
			: await db.query<{ slug: string }>('SELECT slug FROM folders WHERE parent_id = $1', [parentId]);
	const slug = resolveUniqueSlug(
		slugify(name),
		new Set(siblingRes.rows.map((r) => r.slug)),
		'ordner'
	);

	const res = await db.query(
		`INSERT INTO folders (name, slug, parent_id) VALUES ($1, $2, $3) RETURNING *`,
		[name, slug, parentId]
	);
	return mapPgFolder(res.rows[0]);
}

export async function updateFolder(id: number, input: Partial<FolderInput>): Promise<Folder | null> {
	await ensureInitialized();
	const allFolders = await listFolders();
	const current = allFolders.find((f) => f.id === id);
	if (!current) return null;

	const nextName = input.name !== undefined ? input.name.trim().slice(0, 80) : current.name;
	if (!nextName) throw new Error('Ordnername darf nicht leer sein');

	const nextParentId =
		input.parent_id !== undefined
			? typeof input.parent_id === 'number' && input.parent_id > 0
				? input.parent_id
				: null
			: current.parent_id;

	if (nextParentId !== null && !allFolders.some((f) => f.id === nextParentId)) {
		throw new Error('Übergeordneter Ordner nicht gefunden');
	}
	if (wouldCreateFolderCycle(id, nextParentId, allFolders)) {
		throw new Error('Ein Ordner kann nicht in sich selbst verschoben werden');
	}

	const siblingSlugs = new Set(
		allFolders.filter((f) => f.id !== id && f.parent_id === nextParentId).map((f) => f.slug)
	);
	const nextSlug =
		nextName !== current.name || nextParentId !== current.parent_id
			? resolveUniqueSlug(slugify(nextName), siblingSlugs, 'ordner')
			: current.slug;
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const idx = store.folders.findIndex((f) => f.id === id);
		if (idx === -1) return null;
		const updated: Folder = {
			...store.folders[idx],
			name: nextName,
			slug: nextSlug,
			parent_id: nextParentId,
			updated_at: now
		};
		store.folders[idx] = updated;
		writeLocalStore(store);
		return updated;
	}

	const res = await getPool().query(
		`UPDATE folders SET name = $1, slug = $2, parent_id = $3, updated_at = NOW() WHERE id = $4 RETURNING *`,
		[nextName, nextSlug, nextParentId, id]
	);
	return res.rows[0] ? mapPgFolder(res.rows[0]) : null;
}

export async function deleteFolder(id: number): Promise<boolean> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const target = store.folders.find((f) => f.id === id);
		if (!target) return false;
		const fallbackParent = target.parent_id;
		for (const f of store.folders) {
			if (f.parent_id === id) f.parent_id = fallbackParent;
		}
		for (const p of store.posts) {
			if (p.folder_id === id) p.folder_id = fallbackParent;
			if (p.draft_revision && p.draft_revision.folder_id === id) {
				p.draft_revision = { ...p.draft_revision, folder_id: fallbackParent };
			}
		}
		store.folders = store.folders.filter((f) => f.id !== id);
		writeLocalStore(store);
		return true;
	}

	const db = getPool();
	const current = await db.query<{ parent_id: number | null }>(
		'SELECT parent_id FROM folders WHERE id = $1 LIMIT 1',
		[id]
	);
	if (!current.rows[0]) return false;
	const fallbackParent = current.rows[0].parent_id;

	await db.query('UPDATE folders SET parent_id = $1 WHERE parent_id = $2', [fallbackParent, id]);
	await db.query('UPDATE posts SET folder_id = $1 WHERE folder_id = $2', [fallbackParent, id]);
	const res = await db.query('DELETE FROM folders WHERE id = $1', [id]);
	return (res.rowCount ?? 0) > 0;
}

async function normalizeFolderId(folderId: number | null | undefined): Promise<number | null> {
	if (folderId === null || folderId === undefined) return null;
	if (!Number.isInteger(folderId) || folderId < 1) return null;
	const exists = await getFolderById(folderId);
	return exists ? exists.id : null;
}

// ============================================================================
// Posts & Search (Issues #3, #4, #9)
// ============================================================================

function matchesFolderFilter(post: Post, folderFilter: string, folders: Folder[]): boolean {
	if (!folderFilter) return true;
	const clean = folderFilter.trim().toLowerCase();
	if (!clean) return true;
	if (post.folder_id === null) return false;
	if (/^\d+$/.test(clean) && Number(clean) === post.folder_id) return true;
	const pathSegments = buildFolderPathSegments(post.folder_id, folders);
	const pathStr = pathSegments.join('/').toLowerCase();
	if (pathStr === clean || pathStr.startsWith(`${clean}/`)) return true;
	const breadcrumb = buildFolderBreadcrumb(post.folder_id, folders).toLowerCase();
	if (breadcrumb === clean) return true;
	return pathSegments.some((seg) => seg.toLowerCase() === clean);
}

function matchesMitreFilter(post: Post, mitreFilter: string): boolean {
	if (!mitreFilter) return true;
	const clean = mitreFilter.trim().toUpperCase();
	if (!clean) return true;
	const list = post.meta?.mitre_attack ?? [];
	return list.some((id) => {
		const upper = id.toUpperCase();
		return upper === clean || upper.startsWith(`${clean}.`);
	});
}

function matchesSearchQuery(post: Post, query: string): boolean {
	if (!query) return true;
	const terms = query
		.trim()
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean);
	if (terms.length === 0) return true;
	const haystack = [
		post.title,
		post.excerpt,
		post.body_md,
		post.topic,
		post.author_name,
		post.slug,
		...post.tags,
		post.meta?.short ?? '',
		post.meta?.en_term ?? '',
		...(post.meta?.aliases ?? []),
		...(post.meta?.mitre_attack ?? []),
		...(post.meta?.data_sources ?? []),
		post.meta?.format ?? '',
		post.meta?.audience ?? ''
	]
		.join(' ')
		.toLowerCase();
	return terms.every((term) => haystack.includes(term));
}

export async function listPublishedPosts(filter?: string | PublishedFilter): Promise<Post[]> {
	await ensureInitialized();
	const opts: PublishedFilter = typeof filter === 'string' ? { topic: filter } : (filter ?? {});
	const cleanType = opts.type;
	const cleanTopic = opts.topic?.trim() || undefined;
	const cleanFolder = opts.folder?.trim() || undefined;
	const cleanTag = opts.tag?.trim() || undefined;
	const cleanMitre = opts.mitre?.trim() || undefined;
	const cleanQuery = opts.q?.trim() || undefined;

	let posts: Post[];
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		posts = store.posts
			.filter((p) => p.status === 'published')
			.sort((a, b) => (b.issue_number ?? 0) - (a.issue_number ?? 0));
	} else {
		const conditions = [`status = 'published'`];
		const values: unknown[] = [];
		if (cleanType) {
			values.push(cleanType);
			conditions.push(`type = $${values.length}`);
		}
		if (cleanTopic) {
			values.push(cleanTopic.toLowerCase());
			conditions.push(`LOWER(topic) = $${values.length}`);
		}
		if (cleanTag) {
			values.push(cleanTag.toLowerCase());
			conditions.push(`EXISTS (SELECT 1 FROM unnest(tags) AS t WHERE LOWER(t) = $${values.length})`);
		}

		const res = await getPool().query(
			`SELECT * FROM posts WHERE ${conditions.join(' AND ')} ORDER BY issue_number DESC NULLS LAST, published_at DESC`,
			values
		);
		posts = res.rows.map(mapPgPost);
	}

	const folders = cleanFolder ? await listFolders() : [];
	const topicLower = cleanTopic?.toLowerCase();
	const tagLower = cleanTag?.toLowerCase();

	return posts.filter((p) => {
		if (cleanType && p.type !== cleanType) return false;
		if (topicLower && p.topic.toLowerCase() !== topicLower) return false;
		if (tagLower && !p.tags.some((t) => t.toLowerCase() === tagLower)) return false;
		if (cleanFolder && !matchesFolderFilter(p, cleanFolder, folders)) return false;
		if (cleanMitre && !matchesMitreFilter(p, cleanMitre)) return false;
		if (cleanQuery && !matchesSearchQuery(p, cleanQuery)) return false;
		return true;
	});
}

export async function listAllPosts(): Promise<Post[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const rank = (s: ContentStatus) => (s === 'draft' ? 0 : s === 'review' ? 1 : 2);
		return [...store.posts].sort((a, b) => {
			if (a.status !== b.status) return rank(a.status) - rank(b.status);
			return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
		});
	}

	const res = await getPool().query(
		`SELECT * FROM posts ORDER BY CASE WHEN status = 'draft' THEN 0 WHEN status = 'review' THEN 1 ELSE 2 END, updated_at DESC`
	);
	return res.rows.map(mapPgPost);
}

export async function getPostBySlug(slug: string, includeDrafts = false): Promise<Post | null> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const found = store.posts.find((p) => p.slug === slug && (includeDrafts || p.status === 'published'));
		return found ?? null;
	}

	const res = includeDrafts
		? await getPool().query('SELECT * FROM posts WHERE slug = $1 LIMIT 1', [slug])
		: await getPool().query(`SELECT * FROM posts WHERE slug = $1 AND status = 'published' LIMIT 1`, [slug]);
	return res.rows[0] ? mapPgPost(res.rows[0]) : null;
}

/** Finds the post that used to be public at `slug`. A post that has this slug now always wins. */
export async function getPostByOldSlug(slug: string, includeDrafts = false): Promise<Post | null> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const { posts } = readLocalStore();
		if (posts.some((p) => p.slug === slug)) return null;
		return (
			posts.find(
				(p) => p.old_slugs?.includes(slug) && (includeDrafts || p.status === 'published')
			) ?? null
		);
	}

	const res = await getPool().query(
		`SELECT * FROM posts
		 WHERE $1 = ANY(old_slugs) AND ($2 OR status = 'published')
		   AND NOT EXISTS (SELECT 1 FROM posts WHERE slug = $1)
		 ORDER BY id LIMIT 1`,
		[slug, includeDrafts]
	);
	return res.rows[0] ? mapPgPost(res.rows[0]) : null;
}

export async function getPostById(id: number): Promise<Post | null> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		return store.posts.find((p) => p.id === id) ?? null;
	}
	const res = await getPool().query('SELECT * FROM posts WHERE id = $1 LIMIT 1', [id]);
	return res.rows[0] ? mapPgPost(res.rows[0]) : null;
}

export async function listTopics(type?: ContentType): Promise<TopicCount[]> {
	await ensureInitialized();
	const [posts, configured] = await Promise.all([
		listPublishedPosts(type ? { type } : undefined),
		listConfiguredTopics()
	]);
	const orderMap = new Map<string, number>();
	configured.forEach((t, idx) => orderMap.set(t.name.toLowerCase(), idx));

	const counts = new Map<string, { label: string; count: number }>();
	for (const p of posts) {
		const key = p.topic.toLowerCase();
		const cur = counts.get(key);
		if (cur) cur.count += 1;
		else counts.set(key, { label: p.topic, count: 1 });
	}
	return [...counts.values()]
		.map(({ label, count }) => ({ topic: label, count }))
		.sort((a, b) => {
			const oa = orderMap.get(a.topic.toLowerCase()) ?? 9999;
			const ob = orderMap.get(b.topic.toLowerCase()) ?? 9999;
			if (oa !== ob) return oa - ob;
			return b.count - a.count || a.topic.localeCompare(b.topic, 'de');
		});
}

export async function listTags(type?: ContentType): Promise<TagCount[]> {
	await ensureInitialized();
	const posts = await listPublishedPosts(type ? { type } : undefined);
	const counts = new Map<string, { label: string; count: number }>();
	for (const p of posts) {
		const seenInPost = new Set<string>();
		for (const rawTag of p.tags) {
			const key = rawTag.toLowerCase();
			if (seenInPost.has(key)) continue;
			seenInPost.add(key);
			const existing = counts.get(key);
			if (existing) {
				existing.count += 1;
			} else {
				counts.set(key, { label: rawTag, count: 1 });
			}
		}
	}
	return [...counts.values()]
		.map(({ label, count }) => ({ tag: label, count }))
		.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'de', { sensitivity: 'base' }));
}

export async function listMitreTechniques(type?: ContentType): Promise<MitreCount[]> {
	await ensureInitialized();
	const posts = await listPublishedPosts(type ? { type } : undefined);
	const counts = new Map<string, number>();
	for (const p of posts) {
		for (const tech of p.meta?.mitre_attack ?? []) {
			const upper = tech.toUpperCase();
			counts.set(upper, (counts.get(upper) || 0) + 1);
		}
	}
	return [...counts.entries()]
		.map(([technique, count]) => ({ technique, count }))
		.sort((a, b) => b.count - a.count || a.technique.localeCompare(b.technique, 'en'));
}

type SlugRow = { slug: string; old_slugs?: string[] };

/** Old addresses stay reserved, otherwise an old link would suddenly show a different post. */
const takenSlugs = (posts: SlugRow[]) =>
	new Set(posts.flatMap((p) => [p.slug, ...(p.old_slugs ?? [])]));

const MAX_OLD_SLUGS = 50;

function nextOldSlugs(current: Post, nextSlug: string, requested = current.old_slugs ?? []): string[] {
	const wasPublic = current.status === 'published' || current.published_at !== null;
	const slugs = wasPublic ? [...requested, current.slug] : requested;
	return normalizeSlugList(slugs.filter((s) => s !== nextSlug).slice(-MAX_OLD_SLUGS));
}

/** With `fixedSlug` a reserved old address does not change the slug, because a Git file name must win. */
export async function createPost(
	input: PostInput,
	{ fixedSlug = false }: { fixedSlug?: boolean } = {}
): Promise<Post> {
	await ensureInitialized();
	const rawSlug = input.slug?.trim() ? slugify(input.slug) : slugify(input.title);
	const folderId = await normalizeFolderId(input.folder_id);
	const tags = normalizeTags(input.tags);
	const type = normalizeContentType(input.type);
	const status = normalizeContentStatus(input.status);
	const reviewedAt = normalizeReviewedAt(input.reviewed_at);
	const reviewInterval = parseReviewInterval(input.review_interval)?.normalized ?? null;
	const license = (input.license || '').trim() || defaultLicenseForType(type);
	const related = normalizeSlugList(input.related);
	const sources = normalizeStringList(input.sources, 40);
	const aiAssist = normalizeAiAssist(input.ai_assist);
	const meta = normalizeContentMeta(input.meta);
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const existing = fixedSlug ? new Set(store.posts.map((p) => p.slug)) : takenSlugs(store.posts);
		const slug = resolveUniqueSlug(rawSlug, existing);
		const isPub = status === 'published';
		const issueNumber = isPub ? store.nextIssueNumber++ : null;
		const post: Post = {
			id: store.nextPostId++,
			issue_number: issueNumber,
			slug,
			old_slugs: normalizeSlugList(input.old_slugs).filter((s) => s !== slug),
			title: input.title.trim() || 'Ohne Titel',
			type,
			excerpt: input.excerpt.trim(),
			body_md: input.body_md,
			topic: input.topic.trim() || DEFAULT_TOPICS[0],
			tags,
			folder_id: folderId,
			cover_image: input.cover_image?.trim() || null,
			cover_caption: input.cover_caption?.trim() || null,
			author_name: input.author_name,
			author_handle: input.author_handle,
			status,
			reviewed_at: reviewedAt,
			review_interval: reviewInterval,
			license,
			related,
			sources,
			ai_assist: aiAssist,
			meta,
			draft_revision: null,
			published_at: isPub ? now : null,
			created_at: now,
			updated_at: now
		};
		store.posts.push(post);
		writeLocalStore(store);
		return post;
	}

	const db = getPool();
	const { rows } = await db.query<SlugRow>('SELECT slug, old_slugs FROM posts');
	const slug = resolveUniqueSlug(
		rawSlug,
		fixedSlug ? new Set(rows.map((r) => r.slug)) : takenSlugs(rows)
	);
	const isPub = status === 'published';
	let issueNumber: number | null = null;
	if (isPub) {
		const maxRes = await db.query<{ next_num: number }>('SELECT COALESCE(MAX(issue_number), 0) + 1 AS next_num FROM posts');
		issueNumber = Number(maxRes.rows[0]?.next_num || 1);
	}

	const res = await db.query(
		`INSERT INTO posts
			(issue_number, slug, title, type, excerpt, body_md, topic, tags, folder_id, cover_image, cover_caption, author_name, author_handle, status, reviewed_at, review_interval, license, related, sources, ai_assist, meta, published_at, old_slugs)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21::jsonb, $22, $23)
		 RETURNING *`,
		[
			issueNumber,
			slug,
			input.title.trim() || 'Ohne Titel',
			type,
			input.excerpt.trim(),
			input.body_md,
			input.topic.trim() || DEFAULT_TOPICS[0],
			tags,
			folderId,
			input.cover_image?.trim() || null,
			input.cover_caption?.trim() || null,
			input.author_name,
			input.author_handle,
			status,
			reviewedAt,
			reviewInterval,
			license,
			related,
			sources,
			aiAssist,
			JSON.stringify(meta),
			isPub ? now : null,
			normalizeSlugList(input.old_slugs).filter((s) => s !== slug)
		]
	);
	return mapPgPost(res.rows[0]);
}

export async function updatePost(id: number, input: Partial<PostInput>): Promise<Post | null> {
	await ensureInitialized();
	const current = await getPostById(id);
	if (!current) return null;

	const nextType = input.type !== undefined ? normalizeContentType(input.type) : current.type;
	const nextStatus = input.status !== undefined ? normalizeContentStatus(input.status) : current.status;
	const becomingPublished = nextStatus === 'published' && current.status !== 'published';
	const nextFolderId =
		input.folder_id !== undefined ? await normalizeFolderId(input.folder_id) : current.folder_id;
	const nextTags = input.tags !== undefined ? normalizeTags(input.tags) : current.tags;
	const nextReviewedAt =
		input.reviewed_at !== undefined ? normalizeReviewedAt(input.reviewed_at) : current.reviewed_at;
	const nextReviewInterval =
		input.review_interval !== undefined
			? parseReviewInterval(input.review_interval)?.normalized ?? null
			: current.review_interval;
	const nextLicense =
		input.license !== undefined
			? input.license.trim() || defaultLicenseForType(nextType)
			: current.license;
	const nextRelated =
		input.related !== undefined ? normalizeSlugList(input.related) : current.related;
	const nextSources =
		input.sources !== undefined ? normalizeStringList(input.sources, 40) : current.sources;
	const nextAiAssist =
		input.ai_assist !== undefined ? normalizeAiAssist(input.ai_assist) : current.ai_assist;
	const nextMeta =
		input.meta !== undefined ? normalizeContentMeta(input.meta) : current.meta;
	const nextDraftRevision: PostDraftRevision | null =
		nextStatus !== 'published'
			? null
			: input.draft_revision !== undefined
				? input.draft_revision
					? normalizeDraftRevision(input.draft_revision, current)
					: null
				: (current.draft_revision ?? null);
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const idx = store.posts.findIndex((p) => p.id === id);
		if (idx === -1) return null;
		const existing = takenSlugs(store.posts.filter((p) => p.id !== id));
		const nextSlug = input.slug ? resolveUniqueSlug(slugify(input.slug), existing) : current.slug;
		const issueNumber =
			current.issue_number ?? (becomingPublished ? store.nextIssueNumber++ : null);

		const updated: Post = {
			...current,
			slug: nextSlug,
			old_slugs: nextOldSlugs(current, nextSlug, input.old_slugs),
			title: input.title !== undefined ? input.title.trim() || 'Ohne Titel' : current.title,
			type: nextType,
			excerpt: input.excerpt !== undefined ? input.excerpt.trim() : current.excerpt,
			body_md: input.body_md !== undefined ? input.body_md : current.body_md,
			topic: input.topic !== undefined ? input.topic.trim() || DEFAULT_TOPICS[0] : current.topic,
			tags: nextTags,
			folder_id: nextFolderId,
			cover_image: input.cover_image !== undefined ? input.cover_image?.trim() || null : current.cover_image,
			cover_caption: input.cover_caption !== undefined ? input.cover_caption?.trim() || null : current.cover_caption,
			author_name: input.author_name ?? current.author_name,
			author_handle: input.author_handle ?? current.author_handle,
			status: nextStatus,
			reviewed_at: nextReviewedAt,
			review_interval: nextReviewInterval,
			license: nextLicense,
			related: nextRelated,
			sources: nextSources,
			ai_assist: nextAiAssist,
			meta: nextMeta,
			draft_revision: nextDraftRevision,
			issue_number: issueNumber,
			published_at:
				nextStatus === 'published' ? current.published_at || now : current.published_at,
			updated_at: now
		};
		store.posts[idx] = updated;
		writeLocalStore(store);
		return updated;
	}

	const db = getPool();
	let nextSlug = current.slug;
	if (input.slug && slugify(input.slug) !== current.slug) {
		const { rows } = await db.query<SlugRow>('SELECT slug, old_slugs FROM posts WHERE id <> $1', [id]);
		nextSlug = resolveUniqueSlug(slugify(input.slug), takenSlugs(rows));
	}

	let issueNumber = current.issue_number;
	if (issueNumber === null && becomingPublished) {
		const maxRes = await db.query<{ next_num: number }>('SELECT COALESCE(MAX(issue_number), 0) + 1 AS next_num FROM posts');
		issueNumber = Number(maxRes.rows[0]?.next_num || 1);
	}

	const res = await db.query(
		`UPDATE posts SET
			slug = $1,
			title = $2,
			type = $3,
			excerpt = $4,
			body_md = $5,
			topic = $6,
			tags = $7,
			folder_id = $8,
			cover_image = $9,
			cover_caption = $10,
			author_name = $11,
			author_handle = $12,
			status = $13,
			reviewed_at = $14,
			review_interval = $15,
			license = $16,
			related = $17,
			sources = $18,
			ai_assist = $19,
			meta = $20::jsonb,
			draft_revision = $21::jsonb,
			issue_number = $22,
			published_at = $23,
			old_slugs = $24,
			updated_at = NOW()
		 WHERE id = $25
		 RETURNING *`,
		[
			nextSlug,
			input.title !== undefined ? input.title.trim() || 'Ohne Titel' : current.title,
			nextType,
			input.excerpt !== undefined ? input.excerpt.trim() : current.excerpt,
			input.body_md !== undefined ? input.body_md : current.body_md,
			input.topic !== undefined ? input.topic.trim() || DEFAULT_TOPICS[0] : current.topic,
			nextTags,
			nextFolderId,
			input.cover_image !== undefined ? input.cover_image?.trim() || null : current.cover_image,
			input.cover_caption !== undefined ? input.cover_caption?.trim() || null : current.cover_caption,
			input.author_name ?? current.author_name,
			input.author_handle ?? current.author_handle,
			nextStatus,
			nextReviewedAt,
			nextReviewInterval,
			nextLicense,
			nextRelated,
			nextSources,
			nextAiAssist,
			JSON.stringify(nextMeta),
			nextDraftRevision ? JSON.stringify(nextDraftRevision) : null,
			issueNumber,
			nextStatus === 'published' ? current.published_at || now : current.published_at,
			nextOldSlugs(current, nextSlug, input.old_slugs),
			id
		]
	);
	return res.rows[0] ? mapPgPost(res.rows[0]) : null;
}

/**
 * Saves an unpublished revision draft (`draft_revision`) onto a published post
 * without modifying any of the live published fields.
 * If the post is not published, updates the post directly.
 * If the resulting draft matches the live published version exactly, clears `draft_revision`.
 */
export async function savePostDraftRevision(
	id: number,
	input: Partial<PostInput>,
	updatedBy?: string | null
): Promise<Post | null> {
	await ensureInitialized();
	const current = await getPostById(id);
	if (!current) return null;
	if (current.status !== 'published') {
		return updatePost(id, input);
	}

	const base = current.draft_revision ?? current;
	const nextType = input.type !== undefined ? normalizeContentType(input.type) : base.type;
	const nextFolderId =
		input.folder_id !== undefined ? await normalizeFolderId(input.folder_id) : base.folder_id;
	const nextTags = input.tags !== undefined ? normalizeTags(input.tags) : base.tags;
	const nextReviewedAt =
		input.reviewed_at !== undefined ? normalizeReviewedAt(input.reviewed_at) : base.reviewed_at;
	const nextReviewInterval =
		input.review_interval !== undefined
			? parseReviewInterval(input.review_interval)?.normalized ?? null
			: base.review_interval;
	const nextLicense =
		input.license !== undefined
			? input.license.trim() || defaultLicenseForType(nextType)
			: base.license;
	const nextRelated =
		input.related !== undefined ? normalizeSlugList(input.related) : base.related;
	const nextSources =
		input.sources !== undefined ? normalizeStringList(input.sources, 40) : base.sources;
	const nextAiAssist =
		input.ai_assist !== undefined ? normalizeAiAssist(input.ai_assist) : base.ai_assist;
	const nextMeta =
		input.meta !== undefined ? normalizeContentMeta(input.meta) : base.meta;
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const idx = store.posts.findIndex((p) => p.id === id);
		if (idx === -1) return null;
		const existingSlugs = takenSlugs(store.posts.filter((p) => p.id !== id));
		const nextSlug = input.slug ? resolveUniqueSlug(slugify(input.slug), existingSlugs) : base.slug;

		const candidate: PostDraftRevision = {
			slug: nextSlug,
			title: input.title !== undefined ? input.title.trim() || 'Ohne Titel' : base.title,
			type: nextType,
			excerpt: input.excerpt !== undefined ? input.excerpt.trim() : base.excerpt,
			body_md: input.body_md !== undefined ? input.body_md : base.body_md,
			topic: input.topic !== undefined ? input.topic.trim() || DEFAULT_TOPICS[0] : base.topic,
			tags: nextTags,
			folder_id: nextFolderId,
			cover_image:
				input.cover_image !== undefined ? input.cover_image?.trim() || null : base.cover_image,
			cover_caption:
				input.cover_caption !== undefined
					? input.cover_caption?.trim() || null
					: base.cover_caption,
			reviewed_at: nextReviewedAt,
			review_interval: nextReviewInterval,
			license: nextLicense,
			related: nextRelated,
			sources: nextSources,
			ai_assist: nextAiAssist,
			meta: nextMeta,
			updated_at: now,
			updated_by: updatedBy?.trim() || current.draft_revision?.updated_by || null
		};

		const nextDraft = draftRevisionMatchesLive(current, candidate) ? null : candidate;
		const updated: Post = {
			...current,
			draft_revision: nextDraft
		};
		store.posts[idx] = updated;
		writeLocalStore(store);
		return updated;
	}

	const db = getPool();
	let nextSlug = base.slug;
	if (input.slug && slugify(input.slug) !== base.slug) {
		const { rows } = await db.query<SlugRow>('SELECT slug, old_slugs FROM posts WHERE id <> $1', [id]);
		nextSlug = resolveUniqueSlug(slugify(input.slug), takenSlugs(rows));
	}

	const candidate: PostDraftRevision = {
		slug: nextSlug,
		title: input.title !== undefined ? input.title.trim() || 'Ohne Titel' : base.title,
		type: nextType,
		excerpt: input.excerpt !== undefined ? input.excerpt.trim() : base.excerpt,
		body_md: input.body_md !== undefined ? input.body_md : base.body_md,
		topic: input.topic !== undefined ? input.topic.trim() || DEFAULT_TOPICS[0] : base.topic,
		tags: nextTags,
		folder_id: nextFolderId,
		cover_image:
			input.cover_image !== undefined ? input.cover_image?.trim() || null : base.cover_image,
		cover_caption:
			input.cover_caption !== undefined
				? input.cover_caption?.trim() || null
				: base.cover_caption,
		reviewed_at: nextReviewedAt,
		review_interval: nextReviewInterval,
		license: nextLicense,
		related: nextRelated,
		sources: nextSources,
		ai_assist: nextAiAssist,
		meta: nextMeta,
		updated_at: now,
		updated_by: updatedBy?.trim() || current.draft_revision?.updated_by || null
	};

	const nextDraft = draftRevisionMatchesLive(current, candidate) ? null : candidate;
	const res = await db.query(
		`UPDATE posts SET draft_revision = $1::jsonb WHERE id = $2 RETURNING *`,
		[nextDraft ? JSON.stringify(nextDraft) : null, id]
	);
	return res.rows[0] ? mapPgPost(res.rows[0]) : null;
}

/**
 * Publishes the pending update draft (optionally overlaid with latest editor fields)
 * onto the live published post and clears `draft_revision`.
 */
export async function publishPostDraftRevision(
	id: number,
	input?: Partial<PostInput>
): Promise<Post | null> {
	await ensureInitialized();
	const current = await getPostById(id);
	if (!current) return null;

	const draft = current.draft_revision;
	return updatePost(id, {
		slug: input?.slug ?? draft?.slug ?? current.slug,
		title: input?.title ?? draft?.title ?? current.title,
		type: input?.type ?? draft?.type ?? current.type,
		excerpt: input?.excerpt ?? draft?.excerpt ?? current.excerpt,
		body_md: input?.body_md ?? draft?.body_md ?? current.body_md,
		topic: input?.topic ?? draft?.topic ?? current.topic,
		tags: input?.tags ?? draft?.tags ?? current.tags,
		folder_id:
			input?.folder_id !== undefined
				? input.folder_id
				: draft
					? draft.folder_id
					: current.folder_id,
		cover_image:
			input?.cover_image !== undefined
				? input.cover_image
				: draft
					? draft.cover_image
					: current.cover_image,
		cover_caption:
			input?.cover_caption !== undefined
				? input.cover_caption
				: draft
					? draft.cover_caption
					: current.cover_caption,
		reviewed_at:
			input?.reviewed_at !== undefined
				? input.reviewed_at
				: draft
					? draft.reviewed_at
					: current.reviewed_at,
		review_interval:
			input?.review_interval !== undefined
				? input.review_interval
				: draft
					? draft.review_interval
					: current.review_interval,
		license: input?.license ?? draft?.license ?? current.license,
		related: input?.related ?? draft?.related ?? current.related,
		sources: input?.sources ?? draft?.sources ?? current.sources,
		ai_assist:
			input?.ai_assist !== undefined
				? input.ai_assist
				: draft
					? draft.ai_assist
					: current.ai_assist,
		meta: input?.meta ?? draft?.meta ?? current.meta,
		status: 'published',
		draft_revision: null
	});
}

/**
 * Discards the pending update draft on a published post without touching the live version.
 */
export async function discardPostDraftRevision(id: number): Promise<Post | null> {
	await ensureInitialized();
	const current = await getPostById(id);
	if (!current) return null;
	if (!current.draft_revision) return current;

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const idx = store.posts.findIndex((p) => p.id === id);
		if (idx === -1) return null;
		const updated: Post = {
			...store.posts[idx],
			draft_revision: null
		};
		store.posts[idx] = updated;
		writeLocalStore(store);
		return updated;
	}

	const res = await getPool().query(
		`UPDATE posts SET draft_revision = NULL WHERE id = $1 RETURNING *`,
		[id]
	);
	return res.rows[0] ? mapPgPost(res.rows[0]) : null;
}

export async function deletePost(id: number): Promise<boolean> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const before = store.posts.length;
		store.posts = store.posts.filter((p) => p.id !== id);
		if (store.posts.length !== before) {
			store.comments = (store.comments ?? []).filter((c) => c.post_id !== id);
			writeLocalStore(store);
			return true;
		}
		return false;
	}
	const res = await getPool().query('DELETE FROM posts WHERE id = $1', [id]);
	return (res.rowCount ?? 0) > 0;
}

/**
 * Clears all Git-reconstructible content tables (posts, folders, topics, repo_assets)
 * while keeping active sessions and binary uploads intact. Used for full rebuilds from Git (Issue #13).
 */
export async function clearContentForRebuild(): Promise<void> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		store.posts = [];
		store.folders = [];
		store.topics = [];
		store.sectionSettings = defaultSectionVisibilityMap();
		store.cmsTemplates = [];
		store.repoAssets = [];
		store.comments = [];
		store.nextPostId = 1;
		store.nextIssueNumber = 1;
		store.nextFolderId = 1;
		store.nextTopicId = 1;
		store.nextTemplateId = 1;
		writeLocalStore(store);
		return;
	}
	const db = getPool();
	await db.query('TRUNCATE TABLE post_comments, posts, folders, topics, cms_templates, repo_assets RESTART IDENTITY CASCADE');
	await db.query('UPDATE section_settings SET visible = TRUE, updated_at = NOW()');
}

// ============================================================================
// Repo Assets (downloads/ & rules/ synced from Git — Issues #10, #13)
// ============================================================================

export async function saveRepoAsset(
	assetPath: string,
	mimeType: string,
	data: Buffer
): Promise<void> {
	await ensureInitialized();
	const normalized = assetPath.replace(/^\/+/, '');
	const now = new Date().toISOString();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const idx = store.repoAssets.findIndex((a) => a.path === normalized);
		const record = {
			path: normalized,
			mime_type: mimeType,
			data_base64: data.toString('base64'),
			updated_at: now
		};
		if (idx >= 0) store.repoAssets[idx] = record;
		else store.repoAssets.push(record);
		writeLocalStore(store);
		return;
	}

	await getPool().query(
		`INSERT INTO repo_assets (path, mime_type, data, updated_at)
		 VALUES ($1, $2, $3, NOW())
		 ON CONFLICT (path) DO UPDATE SET mime_type = EXCLUDED.mime_type, data = EXCLUDED.data, updated_at = NOW()`,
		[normalized, mimeType, data]
	);
}

export async function getRepoAsset(assetPath: string): Promise<RepoAssetRecord | null> {
	await ensureInitialized();
	const normalized = assetPath.replace(/^\/+/, '');
	if (getDbMode() === 'local') {
		const found = readLocalStore().repoAssets.find((a) => a.path === normalized);
		if (!found) return null;
		return {
			path: found.path,
			mime_type: found.mime_type,
			data: Buffer.from(found.data_base64, 'base64'),
			updated_at: found.updated_at
		};
	}

	const res = await getPool().query('SELECT * FROM repo_assets WHERE path = $1 LIMIT 1', [normalized]);
	if (!res.rows[0]) return null;
	const row = res.rows[0];
	return {
		path: String(row.path),
		mime_type: String(row.mime_type),
		data: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data),
		updated_at: new Date(String(row.updated_at)).toISOString()
	};
}

export async function deleteRepoAsset(assetPath: string): Promise<boolean> {
	await ensureInitialized();
	const normalized = assetPath.replace(/^\/+/, '');
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const before = store.repoAssets.length;
		store.repoAssets = store.repoAssets.filter((a) => a.path !== normalized);
		if (store.repoAssets.length !== before) {
			writeLocalStore(store);
			return true;
		}
		return false;
	}
	const res = await getPool().query('DELETE FROM repo_assets WHERE path = $1', [normalized]);
	return (res.rowCount ?? 0) > 0;
}

/** Site paths of all stored files, without loading their content. */
export async function listAssetPaths(): Promise<Set<string>> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		return new Set([
			...store.repoAssets.map(({ path: assetPath }) => `/${assetPath}`),
			...store.uploads.map(({ id }) => `/uploads/${id}`)
		]);
	}
	const res = await getPool().query<{ path: string }>(
		"SELECT '/' || path AS path FROM repo_assets UNION SELECT '/uploads/' || id FROM uploads"
	);
	return new Set(res.rows.map((row) => row.path));
}

// ============================================================================
// Uploads & Backup/Restore (Issues #10, #13)
// ============================================================================

function normalizeUploadSourceKind(value: unknown): UploadSourceKind {
	return value === 'draw_snapshot' ? 'draw_snapshot' : 'upload';
}

function normalizeDrawSpace(value: unknown): DrawSpace | null {
	return value === 'private' || value === 'team' ? value : null;
}

export async function saveUpload(
	filename: string,
	mimeType: string,
	data: Buffer,
	createdBy: string,
	meta: DrawingUploadMeta = {}
): Promise<string> {
	await ensureInitialized();
	const ext = path.extname(filename).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
	const id = `${crypto.randomBytes(10).toString('hex')}${ext}`;
	const now = new Date().toISOString();
	const sourceKind: UploadSourceKind = meta.source_kind ?? (meta.draw_drawing_id ? 'draw_snapshot' : 'upload');
	const drawDrawingId = meta.draw_drawing_id?.trim() || null;
	const drawDrawingName = meta.draw_drawing_name?.trim() || null;
	const drawSpace = normalizeDrawSpace(meta.draw_space);
	const drawExportedAt = meta.draw_exported_at || (drawDrawingId ? now : null);
	const drawCrop = normalizeDrawCrop(meta.draw_crop);

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		store.uploads.push({
			id,
			filename,
			mime_type: mimeType,
			data_base64: data.toString('base64'),
			created_by: createdBy,
			created_at: now,
			source_kind: sourceKind,
			draw_drawing_id: drawDrawingId,
			draw_drawing_name: drawDrawingName,
			draw_space: drawSpace,
			draw_exported_at: drawExportedAt,
			draw_crop: drawCrop
		});
		writeLocalStore(store);
		return id;
	}

	await getPool().query(
		`INSERT INTO uploads
			(id, filename, mime_type, data, created_by, source_kind, draw_drawing_id, draw_drawing_name, draw_space, draw_exported_at, draw_crop)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)`,
		[
			id,
			filename,
			mimeType,
			data,
			createdBy,
			sourceKind,
			drawDrawingId,
			drawDrawingName,
			drawSpace,
			drawExportedAt,
			drawCrop ? JSON.stringify(drawCrop) : null
		]
	);
	return id;
}

export async function getUpload(id: string): Promise<UploadRecord | null> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const found = readLocalStore().uploads.find((u) => u.id === id);
		if (!found) return null;
		return {
			id: found.id,
			filename: found.filename,
			mime_type: found.mime_type,
			data: Buffer.from(found.data_base64, 'base64'),
			created_by: found.created_by,
			created_at: found.created_at,
			source_kind: normalizeUploadSourceKind(found.source_kind),
			draw_drawing_id: found.draw_drawing_id ?? null,
			draw_drawing_name: found.draw_drawing_name ?? null,
			draw_space: normalizeDrawSpace(found.draw_space),
			draw_exported_at: found.draw_exported_at ?? null,
			draw_crop: normalizeDrawCrop(found.draw_crop)
		};
	}

	const res = await getPool().query('SELECT * FROM uploads WHERE id = $1 LIMIT 1', [id]);
	if (!res.rows[0]) return null;
	const row = res.rows[0];
	return {
		id: String(row.id),
		filename: String(row.filename),
		mime_type: String(row.mime_type),
		data: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data),
		created_by: String(row.created_by),
		created_at: new Date(String(row.created_at)).toISOString(),
		source_kind: normalizeUploadSourceKind(row.source_kind),
		draw_drawing_id: row.draw_drawing_id ? String(row.draw_drawing_id) : null,
		draw_drawing_name: row.draw_drawing_name ? String(row.draw_drawing_name) : null,
		draw_space: normalizeDrawSpace(row.draw_space),
		draw_exported_at: row.draw_exported_at ? new Date(String(row.draw_exported_at)).toISOString() : null,
		draw_crop: normalizeDrawCrop(row.draw_crop)
	};
}

export async function exportUploadsBackup(): Promise<UploadBackupEntry[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		return readLocalStore().uploads.map((u) => ({
			id: u.id,
			filename: u.filename,
			mime_type: u.mime_type,
			data_base64: u.data_base64,
			created_by: u.created_by,
			created_at: u.created_at,
			source_kind: normalizeUploadSourceKind(u.source_kind),
			draw_drawing_id: u.draw_drawing_id ?? null,
			draw_drawing_name: u.draw_drawing_name ?? null,
			draw_space: normalizeDrawSpace(u.draw_space),
			draw_exported_at: u.draw_exported_at ?? null,
			draw_crop: normalizeDrawCrop(u.draw_crop)
		}));
	}

	const res = await getPool().query('SELECT * FROM uploads ORDER BY created_at ASC');
	return res.rows.map((row) => {
		const buf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
		return {
			id: String(row.id),
			filename: String(row.filename),
			mime_type: String(row.mime_type),
			data_base64: buf.toString('base64'),
			created_by: String(row.created_by),
			created_at: new Date(String(row.created_at)).toISOString(),
			source_kind: normalizeUploadSourceKind(row.source_kind),
			draw_drawing_id: row.draw_drawing_id ? String(row.draw_drawing_id) : null,
			draw_drawing_name: row.draw_drawing_name ? String(row.draw_drawing_name) : null,
			draw_space: normalizeDrawSpace(row.draw_space),
			draw_exported_at: row.draw_exported_at ? new Date(String(row.draw_exported_at)).toISOString() : null,
			draw_crop: normalizeDrawCrop(row.draw_crop)
		};
	});
}

export function validateUploadBackupEntry(
	raw: unknown
): { ok: true; entry: UploadBackupEntry; buffer: Buffer } | { ok: false; reason: string } {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return { ok: false, reason: 'Eintrag ist kein Objekt' };
	}
	const item = raw as Partial<UploadBackupEntry>;
	if (!isSafeUploadId(item.id)) {
		return { ok: false, reason: 'Ungültige Upload-ID' };
	}
	if (typeof item.data_base64 !== 'string' || !item.data_base64.trim()) {
		return { ok: false, reason: 'Fehlende Datei-Daten' };
	}
	if (item.data_base64.length > Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 16) {
		return { ok: false, reason: 'Upload überschreitet das Limit von 8 MB' };
	}
	if (!isAllowedUploadMime(item.mime_type)) {
		return { ok: false, reason: 'Nicht erlaubter MIME-Typ' };
	}
	const buf = Buffer.from(item.data_base64, 'base64');
	if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
		return { ok: false, reason: 'Datei ist leer oder größer als 8 MB' };
	}
	const baseMime = normalizeBaseMime(item.mime_type);
	if (ALLOWED_IMAGE_MIME.has(baseMime)) {
		const imgCheck = validateImageBuffer(baseMime, buf);
		if (!imgCheck.ok) {
			return { ok: false, reason: imgCheck.reason };
		}
	}
	const safeFilename =
		typeof item.filename === 'string' && item.filename.trim()
			? item.filename.trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180)
			: item.id;
	const createdBy =
		typeof item.created_by === 'string' && item.created_by.trim()
			? item.created_by.trim().slice(0, 100)
			: 'restore';
	const createdAt =
		typeof item.created_at === 'string' && !Number.isNaN(Date.parse(item.created_at))
			? new Date(item.created_at).toISOString()
			: new Date().toISOString();

	return {
		ok: true,
		buffer: buf,
		entry: {
			id: item.id,
			filename: safeFilename || item.id,
			mime_type: item.mime_type.trim(),
			data_base64: buf.toString('base64'),
			created_by: createdBy,
			created_at: createdAt,
			source_kind: normalizeUploadSourceKind(item.source_kind),
			draw_drawing_id: typeof item.draw_drawing_id === 'string' ? item.draw_drawing_id.trim() || null : null,
			draw_drawing_name:
				typeof item.draw_drawing_name === 'string' ? item.draw_drawing_name.trim() || null : null,
			draw_space: normalizeDrawSpace(item.draw_space),
			draw_exported_at:
				typeof item.draw_exported_at === 'string' && !Number.isNaN(Date.parse(item.draw_exported_at))
					? new Date(item.draw_exported_at).toISOString()
					: null,
			draw_crop: normalizeDrawCrop(item.draw_crop)
		}
	};
}

export async function restoreUploadsBackup(entries: UploadBackupEntry[]): Promise<number> {
	await ensureInitialized();
	const validated: Array<{ entry: UploadBackupEntry; buffer: Buffer }> = [];
	for (const raw of entries.slice(0, MAX_BACKUP_RESTORE_ENTRIES)) {
		const check = validateUploadBackupEntry(raw);
		if (!check.ok) continue;
		validated.push({ entry: check.entry, buffer: check.buffer });
	}
	let restored = 0;
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const byId = new Map(store.uploads.map((u, idx) => [u.id, idx]));
		for (const { entry } of validated) {
			const existingIdx = byId.get(entry.id);
			if (existingIdx !== undefined) {
				store.uploads[existingIdx] = entry;
			} else {
				byId.set(entry.id, store.uploads.length);
				store.uploads.push(entry);
			}
			restored++;
		}
		writeLocalStore(store);
		return restored;
	}

	const db = getPool();
	for (const { entry, buffer } of validated) {
		await db.query(
			`INSERT INTO uploads
				(id, filename, mime_type, data, created_by, source_kind, draw_drawing_id, draw_drawing_name, draw_space, draw_exported_at, draw_crop, created_at)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)
			 ON CONFLICT (id) DO UPDATE SET
				filename = EXCLUDED.filename,
				mime_type = EXCLUDED.mime_type,
				data = EXCLUDED.data,
				source_kind = EXCLUDED.source_kind,
				draw_drawing_id = EXCLUDED.draw_drawing_id,
				draw_drawing_name = EXCLUDED.draw_drawing_name,
				draw_space = EXCLUDED.draw_space,
				draw_exported_at = EXCLUDED.draw_exported_at,
				draw_crop = EXCLUDED.draw_crop`,
			[
				entry.id,
				entry.filename,
				entry.mime_type,
				buffer,
				entry.created_by,
				entry.source_kind,
				entry.draw_drawing_id,
				entry.draw_drawing_name,
				entry.draw_space,
				entry.draw_exported_at,
				entry.draw_crop ? JSON.stringify(entry.draw_crop) : null,
				entry.created_at
			]
		);
		restored++;
	}
	return restored;
}

// The front page needs only the lead cover's type, never upload contents or Draw metadata.
export async function isDrawingUploadUrl(url: string | null): Promise<boolean> {
	if (!url?.startsWith('/uploads/')) return false;
	const id = url.slice('/uploads/'.length);
	if (!isSafeUploadId(id)) return false;

	await ensureInitialized();
	if (getDbMode() === 'local') {
		return readLocalStore().uploads.some(
			(u) => u.id === id && (u.source_kind === 'draw_snapshot' || Boolean(u.draw_drawing_id))
		);
	}
	const result = await getPool().query(
		"SELECT 1 FROM uploads WHERE id = $1 AND (source_kind = 'draw_snapshot' OR draw_drawing_id IS NOT NULL)",
		[id]
	);
	return result.rows.length > 0;
}

export async function listDrawingUploadSummaries(): Promise<DrawingUploadSummary[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		return readLocalStore()
			.uploads.filter((u) => u.source_kind === 'draw_snapshot' || Boolean(u.draw_drawing_id))
			.map((u) => ({
				id: u.id,
				url: `/uploads/${u.id}`,
				filename: u.filename,
				source_kind: 'draw_snapshot' as const,
				draw_drawing_id: u.draw_drawing_id ?? null,
				draw_drawing_name: u.draw_drawing_name ?? null,
				draw_space: normalizeDrawSpace(u.draw_space),
				draw_exported_at: u.draw_exported_at ?? null,
				draw_crop: normalizeDrawCrop(u.draw_crop),
				created_at: u.created_at
			}));
	}

	const res = await getPool().query(
		`SELECT id, filename, source_kind, draw_drawing_id, draw_drawing_name, draw_space, draw_exported_at, draw_crop, created_at
		 FROM uploads
		 WHERE source_kind = 'draw_snapshot' OR draw_drawing_id IS NOT NULL`
	);
	return res.rows.map((row) => ({
		id: String(row.id),
		url: `/uploads/${String(row.id)}`,
		filename: String(row.filename),
		source_kind: 'draw_snapshot' as const,
		draw_drawing_id: row.draw_drawing_id ? String(row.draw_drawing_id) : null,
		draw_drawing_name: row.draw_drawing_name ? String(row.draw_drawing_name) : null,
		draw_space: normalizeDrawSpace(row.draw_space),
		draw_exported_at: row.draw_exported_at ? new Date(String(row.draw_exported_at)).toISOString() : null,
		draw_crop: normalizeDrawCrop(row.draw_crop),
		created_at: new Date(String(row.created_at)).toISOString()
	}));
}

export async function unlinkDrawingUpload(id: string): Promise<boolean> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const idx = store.uploads.findIndex((u) => u.id === id);
		if (idx === -1) return false;
		store.uploads[idx] = {
			...store.uploads[idx],
			draw_drawing_id: null,
			draw_drawing_name: null,
			draw_space: null,
			draw_exported_at: null,
			draw_crop: null
		};
		writeLocalStore(store);
		return true;
	}

	const res = await getPool().query(
		`UPDATE uploads
		 SET draw_drawing_id = NULL, draw_drawing_name = NULL, draw_space = NULL, draw_exported_at = NULL, draw_crop = NULL
		 WHERE id = $1`,
		[id]
	);
	return (res.rowCount ?? 0) > 0;
}

// ============================================================================
// Sessions
// ============================================================================

export async function createSession(session: SessionRecord): Promise<void> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const now = Date.now();
		store.sessions = store.sessions.filter((s) => new Date(s.expires_at).getTime() > now);
		store.sessions.push(session);
		writeLocalStore(store);
		return;
	}

	const db = getPool();
	await db.query('DELETE FROM sessions WHERE expires_at < NOW()');
	await db.query(
		`INSERT INTO sessions (id, author_name, author_handle, author_email, auth_source, expires_at)
		 VALUES ($1, $2, $3, $4, $5, $6)`,
		[
			session.id,
			session.author_name,
			session.author_handle,
			session.author_email,
			session.auth_source,
			session.expires_at
		]
	);
}

export async function getSession(hashedId: string): Promise<SessionRecord | null> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const found = store.sessions.find((s) => s.id === hashedId);
		if (!found) return null;
		if (new Date(found.expires_at).getTime() <= Date.now()) {
			store.sessions = store.sessions.filter((s) => s.id !== hashedId);
			writeLocalStore(store);
			return null;
		}
		return found;
	}

	const res = await getPool().query(
		`SELECT * FROM sessions WHERE id = $1 AND expires_at > NOW() LIMIT 1`,
		[hashedId]
	);
	if (!res.rows[0]) return null;
	const r = res.rows[0];
	return {
		id: String(r.id),
		author_name: String(r.author_name),
		author_handle: String(r.author_handle),
		author_email: String(r.author_email),
		auth_source: r.auth_source === 'oidc' ? 'oidc' : 'local',
		expires_at: new Date(String(r.expires_at)).toISOString()
	};
}

export async function deleteSession(hashedId: string): Promise<void> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		store.sessions = store.sessions.filter((s) => s.id !== hashedId);
		writeLocalStore(store);
		return;
	}
	await getPool().query('DELETE FROM sessions WHERE id = $1', [hashedId]);
}

// ============================================================================
// Personal access tokens (only valid for /mcp)
// ============================================================================

export function normalizeApiTokenScope(raw: unknown): ApiTokenScope {
	return raw === 'content' ? 'content' : 'comments';
}

function mapPgApiToken(row: Record<string, unknown>): ApiTokenRecord {
	return {
		id: String(row.id),
		scope: normalizeApiTokenScope(row.scope),
		token_hash: String(row.token_hash),
		name: String(row.name),
		author_name: String(row.author_name),
		author_handle: String(row.author_handle),
		created_at: new Date(String(row.created_at)).toISOString(),
		expires_at: new Date(String(row.expires_at)).toISOString()
	};
}

function isUnexpired(token: ApiTokenRecord): boolean {
	return new Date(token.expires_at).getTime() > Date.now();
}

export async function createApiToken(token: ApiTokenRecord): Promise<void> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		store.apiTokens = [...(store.apiTokens ?? []).filter(isUnexpired), token];
		writeLocalStore(store);
		return;
	}
	const db = getPool();
	await db.query('DELETE FROM api_tokens WHERE expires_at < NOW()');
	await db.query(
		`INSERT INTO api_tokens (id, token_hash, name, author_name, author_handle, created_at, expires_at, scope)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
		[
			token.id,
			token.token_hash,
			token.name,
			token.author_name,
			token.author_handle,
			token.created_at,
			token.expires_at,
			token.scope
		]
	);
}

export async function listApiTokens(authorHandle: string): Promise<ApiTokenRecord[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		return (readLocalStore().apiTokens ?? []).filter(
			(t) => t.author_handle === authorHandle && isUnexpired(t)
		);
	}
	const res = await getPool().query(
		`SELECT * FROM api_tokens WHERE author_handle = $1 AND expires_at > NOW() ORDER BY created_at ASC`,
		[authorHandle]
	);
	return res.rows.map(mapPgApiToken);
}

export async function getApiTokenByHash(tokenHash: string): Promise<ApiTokenRecord | null> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		return (
			(readLocalStore().apiTokens ?? []).find((t) => t.token_hash === tokenHash && isUnexpired(t)) ??
			null
		);
	}
	const res = await getPool().query(
		`SELECT * FROM api_tokens WHERE token_hash = $1 AND expires_at > NOW() LIMIT 1`,
		[tokenHash]
	);
	return res.rows[0] ? mapPgApiToken(res.rows[0]) : null;
}

export async function deleteApiToken(id: string, authorHandle: string): Promise<boolean> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const list = store.apiTokens ?? [];
		const next = list.filter((t) => !(t.id === id && t.author_handle === authorHandle));
		if (next.length === list.length) return false;
		store.apiTokens = next;
		writeLocalStore(store);
		return true;
	}
	const res = await getPool().query(
		'DELETE FROM api_tokens WHERE id = $1 AND author_handle = $2',
		[id, authorHandle]
	);
	return (res.rowCount ?? 0) > 0;
}

// ============================================================================
// Editorial Comments
// ============================================================================

function normalizeCommentReplies(raw: unknown): PostCommentReply[] {
	let list: unknown = raw;
	if (typeof list === 'string') {
		try {
			list = JSON.parse(list);
		} catch {
			return [];
		}
	}
	if (!Array.isArray(list)) return [];
	return list
		.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
		.map((r) => ({
			id: String(r.id || ''),
			author_name: String(r.author_name || 'Redaktion'),
			author_handle: String(r.author_handle || 'editor'),
			body: String(r.body || ''),
			...(r.via_connector === true ? { via_connector: true } : {}),
			...(r.ai === true ? { ai: true } : {}),
			...(typeof r.suggestion === 'string' ? { suggestion: r.suggestion } : {}),
			...(typeof r.replaced_suggestion === 'string'
				? { replaced_suggestion: r.replaced_suggestion }
				: {}),
			...normalizeReplyUrl('suggestion_url', r),
			...normalizeReplyUrl('replaced_suggestion_url', r),
			created_at: String(r.created_at || new Date().toISOString())
		}))
		.filter((r) => r.id && (r.body || 'suggestion' in r));
}

function normalizeReplyUrl(
	field: 'suggestion_url' | 'replaced_suggestion_url',
	reply: Record<string, unknown>
) {
	const url = safeLinkUrl(reply[field]);
	return url ? { [field]: url } : {};
}

function normalizeCommentKind(raw: unknown): PostCommentKind {
	return raw === 'spellcheck' ? 'spellcheck' : 'comment';
}

function normalizeCommentCategory(raw: unknown): PostCommentCategory | null {
	if (raw === 'rechtschreibung' || raw === 'grammatik' || raw === 'zeichensetzung') {
		return raw;
	}
	return null;
}

export const MAX_SUGGESTION_CHARS = 280;

function normalizeCommentSuggestion(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const clean = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_SUGGESTION_CHARS);
	return clean ? clean : null;
}

function mapPgComment(row: Record<string, unknown>): PostComment {
	return {
		id: String(row.id),
		post_id: Number(row.post_id),
		quote: String(row.quote ?? ''),
		body: String(row.body ?? ''),
		kind: normalizeCommentKind(row.kind),
		category: normalizeCommentCategory(row.category),
		suggestion: normalizeCommentSuggestion(row.suggestion),
		suggestion_url: safeLinkUrl(row.suggestion_url),
		author_name: String(row.author_name ?? 'Redaktion'),
		author_handle: String(row.author_handle ?? 'editor'),
		resolved: Boolean(row.resolved),
		resolved_by: row.resolved_by ? String(row.resolved_by) : null,
		resolved_at: row.resolved_at ? new Date(String(row.resolved_at)).toISOString() : null,
		via_connector: Boolean(row.via_connector),
		replies: normalizeCommentReplies(row.replies),
		created_at: new Date(String(row.created_at)).toISOString(),
		updated_at: new Date(String(row.updated_at)).toISOString()
	};
}

function normalizeLocalComment(c: PostComment): PostComment {
	return {
		...c,
		kind: normalizeCommentKind(c.kind),
		category: normalizeCommentCategory(c.category),
		suggestion: normalizeCommentSuggestion(c.suggestion),
		suggestion_url: safeLinkUrl(c.suggestion_url),
		replies: normalizeCommentReplies(c.replies)
	};
}

export async function listPostComments(postId: number): Promise<PostComment[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		return (readLocalStore().comments ?? [])
			.filter((c) => c.post_id === postId)
			.map(normalizeLocalComment)
			.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
	}
	const res = await getPool().query(
		`SELECT * FROM post_comments WHERE post_id = $1 ORDER BY created_at ASC`,
		[postId]
	);
	return res.rows.map(mapPgComment);
}

export async function countOpenCommentsByPost(): Promise<Map<number, number>> {
	await ensureInitialized();
	const counts = new Map<number, number>();
	if (getDbMode() === 'local') {
		for (const c of readLocalStore().comments ?? []) {
			if (!c.resolved) counts.set(c.post_id, (counts.get(c.post_id) ?? 0) + 1);
		}
		return counts;
	}
	const res = await getPool().query(
		'SELECT post_id, COUNT(*) AS count FROM post_comments WHERE resolved = FALSE GROUP BY post_id'
	);
	for (const row of res.rows) counts.set(Number(row.post_id), Number(row.count));
	return counts;
}

export async function createPostComment(input: {
	post_id: number;
	quote?: string;
	body: string;
	kind?: PostCommentKind;
	category?: PostCommentCategory | null;
	suggestion?: string | null;
	suggestion_url?: string | null;
	author_name: string;
	author_handle: string;
	via_connector?: boolean;
}): Promise<PostComment> {
	await ensureInitialized();
	const body = input.body.trim().slice(0, 4000);
	const suggestion = normalizeCommentSuggestion(input.suggestion);
	const suggestionUrl = suggestion && safeLinkUrl(input.suggestion_url);
	if (!body && !suggestion) throw new Error('Kommentar darf nicht leer sein');
	const quote = (input.quote || '').replace(/\s+/g, ' ').trim().slice(0, 280);
	const kind = normalizeCommentKind(input.kind);
	const category = normalizeCommentCategory(input.category);
	const viaConnector = input.via_connector === true;
	const id = crypto.randomBytes(10).toString('hex');
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const comment: PostComment = {
			id,
			post_id: input.post_id,
			quote,
			body,
			kind,
			category,
			suggestion,
			suggestion_url: suggestionUrl,
			author_name: input.author_name,
			author_handle: input.author_handle,
			via_connector: viaConnector,
			resolved: false,
			resolved_by: null,
			resolved_at: null,
			replies: [],
			created_at: now,
			updated_at: now
		};
		store.comments = [...(store.comments ?? []), comment];
		writeLocalStore(store);
		return comment;
	}

	const res = await getPool().query(
		`INSERT INTO post_comments (id, post_id, quote, body, kind, category, suggestion, suggestion_url, author_name, author_handle, via_connector)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
		 RETURNING *`,
		[
			id,
			input.post_id,
			quote,
			body,
			kind,
			category,
			suggestion,
			suggestionUrl,
			input.author_name,
			input.author_handle,
			viaConnector
		]
	);
	return mapPgComment(res.rows[0]);
}

export async function replaceOpenSpellcheckComments(
	postId: number,
	items: Array<{
		quote: string;
		body: string;
		category: PostCommentCategory;
		suggestion: string | null;
		author_name: string;
		author_handle: string;
	}>
): Promise<{ created: PostComment[]; removedCount: number; comments: PostComment[] }> {
	await ensureInitialized();
	const baseTime = Date.now();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const existing = (store.comments ?? []).map(normalizeLocalComment);
		const kept: PostComment[] = [];
		let removedCount = 0;

		for (const c of existing) {
			const isStaleAi =
				c.post_id === postId &&
				c.kind === 'spellcheck' &&
				!c.resolved &&
				c.replies.length === 0;
			if (isStaleAi) {
				removedCount += 1;
			} else {
				kept.push(c);
			}
		}

		const created: PostComment[] = [];
		for (let i = 0; i < items.length; i++) {
			const item = items[i];
			const body = item.body.trim().slice(0, 4000);
			if (!body) continue;
			const quote = item.quote.replace(/\s+/g, ' ').trim().slice(0, 280);
			const suggestion = normalizeCommentSuggestion(item.suggestion);
			const ts = new Date(baseTime + i).toISOString();
			created.push({
				id: crypto.randomBytes(10).toString('hex'),
				post_id: postId,
				quote,
				body,
				kind: 'spellcheck',
				category: normalizeCommentCategory(item.category),
				suggestion,
				suggestion_url: null,
				author_name: item.author_name,
				author_handle: item.author_handle,
				resolved: false,
				resolved_by: null,
				resolved_at: null,
				replies: [],
				created_at: ts,
				updated_at: ts
			});
		}

		store.comments = [...kept, ...created];
		writeLocalStore(store);
		const comments = store.comments
			.filter((c) => c.post_id === postId)
			.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
		return { created, removedCount, comments };
	}

	const db = getPool();
	const delRes = await db.query(
		`DELETE FROM post_comments
		 WHERE post_id = $1
		   AND kind = 'spellcheck'
		   AND resolved = FALSE
		   AND jsonb_array_length(replies) = 0`,
		[postId]
	);
	const removedCount = delRes.rowCount ?? 0;

	const created: PostComment[] = [];
	for (let i = 0; i < items.length; i++) {
		const item = items[i];
		const body = item.body.trim().slice(0, 4000);
		if (!body) continue;
		const quote = item.quote.replace(/\s+/g, ' ').trim().slice(0, 280);
		const suggestion = normalizeCommentSuggestion(item.suggestion);
		const id = crypto.randomBytes(10).toString('hex');
		const ts = new Date(baseTime + i).toISOString();
		const res = await db.query(
			`INSERT INTO post_comments (
				id, post_id, quote, body, kind, category, suggestion, author_name, author_handle, created_at, updated_at
			)
			VALUES ($1, $2, $3, $4, 'spellcheck', $5, $6, $7, $8, $9, $9)
			RETURNING *`,
			[
				id,
				postId,
				quote,
				body,
				normalizeCommentCategory(item.category),
				suggestion,
				item.author_name,
				item.author_handle,
				ts
			]
		);
		if (res.rows[0]) created.push(mapPgComment(res.rows[0]));
	}

	const comments = await listPostComments(postId);
	return { created, removedCount, comments };
}

export async function addPostCommentReply(
	postId: number,
	commentId: string,
	input: {
		body: string;
		author_name: string;
		author_handle: string;
		via_connector?: boolean;
		ai?: boolean;
		/** Replaces the comment's current suggestion, including its link. */
		suggestion?: string | null;
		suggestion_url?: string | null;
	}
): Promise<PostComment | null> {
	await ensureInitialized();
	const body = input.body.trim().slice(0, 4000);
	const suggestion = normalizeCommentSuggestion(input.suggestion);
	const suggestionUrl = suggestion && safeLinkUrl(input.suggestion_url);
	if (!body && !suggestion) throw new Error('Antwort darf nicht leer sein');
	const now = new Date().toISOString();
	const reply: PostCommentReply = {
		id: crypto.randomBytes(8).toString('hex'),
		author_name: input.author_name,
		author_handle: input.author_handle,
		body,
		...(input.via_connector ? { via_connector: true } : {}),
		...(input.ai ? { ai: true } : {}),
		...(suggestion ? { suggestion } : {}),
		...(suggestionUrl ? { suggestion_url: suggestionUrl } : {}),
		created_at: now
	};

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const list = store.comments ?? [];
		const idx = list.findIndex((c) => c.id === commentId && c.post_id === postId);
		if (idx === -1) return null;
		const existing = normalizeLocalComment(list[idx]);
		if (suggestion && existing.suggestion) {
			reply.replaced_suggestion = existing.suggestion;
			if (existing.suggestion_url) reply.replaced_suggestion_url = existing.suggestion_url;
		}
		const replies = [...existing.replies.slice(-99), reply];
		const updated: PostComment = {
			...existing,
			replies,
			suggestion: suggestion ?? existing.suggestion,
			suggestion_url: suggestion ? suggestionUrl : existing.suggestion_url,
			updated_at: now
		};
		list[idx] = updated;
		store.comments = list;
		writeLocalStore(store);
		return updated;
	}

	// One statement, so replies that arrive at the same time do not overwrite each other.
	const res = await getPool().query(
		`UPDATE post_comments
		 SET replies = (CASE WHEN jsonb_array_length(replies) >= 100 THEN replies - 0 ELSE replies END)
		       || jsonb_build_array($1::jsonb || CASE
		            WHEN $2::text IS NOT NULL AND suggestion IS NOT NULL
		            THEN jsonb_strip_nulls(jsonb_build_object(
		              'replaced_suggestion', suggestion, 'replaced_suggestion_url', suggestion_url))
		            ELSE '{}'::jsonb END),
		     suggestion = COALESCE($2::text, suggestion),
		     suggestion_url = CASE WHEN $2::text IS NULL THEN suggestion_url ELSE $5::text END,
		     updated_at = NOW()
		 WHERE id = $3 AND post_id = $4
		 RETURNING *`,
		[JSON.stringify(reply), suggestion, commentId, postId, suggestionUrl]
	);
	return res.rows[0] ? mapPgComment(res.rows[0]) : null;
}

export async function setPostCommentResolved(
	postId: number,
	commentId: string,
	resolved: boolean,
	actorName: string
): Promise<PostComment | null> {
	await ensureInitialized();
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const list = store.comments ?? [];
		const idx = list.findIndex((c) => c.id === commentId && c.post_id === postId);
		if (idx === -1) return null;
		const updated: PostComment = {
			...list[idx],
			resolved,
			resolved_by: resolved ? actorName : null,
			resolved_at: resolved ? now : null,
			updated_at: now
		};
		list[idx] = updated;
		store.comments = list;
		writeLocalStore(store);
		return updated;
	}

	const res = await getPool().query(
		`UPDATE post_comments
		 SET resolved = $1, resolved_by = $2, resolved_at = $3, updated_at = NOW()
		 WHERE id = $4 AND post_id = $5
		 RETURNING *`,
		[resolved, resolved ? actorName : null, resolved ? now : null, commentId, postId]
	);
	return res.rows[0] ? mapPgComment(res.rows[0]) : null;
}

export async function deletePostComment(postId: number, commentId: string): Promise<boolean> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const list = store.comments ?? [];
		const next = list.filter((c) => !(c.id === commentId && c.post_id === postId));
		if (next.length === list.length) return false;
		store.comments = next;
		writeLocalStore(store);
		return true;
	}
	const res = await getPool().query(`DELETE FROM post_comments WHERE id = $1 AND post_id = $2`, [
		commentId,
		postId
	]);
	return (res.rowCount ?? 0) > 0;
}

// ============================================================================
// Section Visibility Settings (sections.json)
// ============================================================================

/** Words added to the shared CMS dictionary. */
export async function listSpellingWords(): Promise<string[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') return readLocalStore().spellingWords ?? [];
	const res = await getPool().query('SELECT word FROM spelling_words');
	return res.rows.map((row) => String(row.word));
}

export async function addSpellingWord(word: string, addedBy: string): Promise<void> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		store.spellingWords = [...new Set([...(store.spellingWords ?? []), word])];
		writeLocalStore(store);
		return;
	}
	await getPool().query(
		'INSERT INTO spelling_words (word, added_by) VALUES ($1, $2) ON CONFLICT (word) DO NOTHING',
		[word, addedBy]
	);
}

export async function listSectionSettings(): Promise<SectionSettingRecord[]> {
	await ensureInitialized();
	const now = new Date().toISOString();
	if (getDbMode() === 'local') {
		const map = normalizeSectionVisibilityMap(readLocalStore().sectionSettings);
		return CONTENT_TYPES.map((type) => ({
			type,
			visible: map[type],
			updated_at: now
		}));
	}
	const res = await getPool().query('SELECT type, visible, updated_at FROM section_settings');
	const byType = new Map<ContentType, SectionSettingRecord>();
	for (const row of res.rows) {
		const t = normalizeContentType(row.type);
		byType.set(t, {
			type: t,
			visible: Boolean(row.visible),
			updated_at: row.updated_at ? new Date(String(row.updated_at)).toISOString() : now
		});
	}
	return CONTENT_TYPES.map((type) => byType.get(type) ?? { type, visible: true, updated_at: now });
}

export async function getVisibleContentTypes(): Promise<ContentType[]> {
	const settings = await listSectionSettings();
	return settings.filter((s) => s.visible).map((s) => s.type);
}

export async function isSectionVisible(type: ContentType): Promise<boolean> {
	const settings = await listSectionSettings();
	return settings.find((s) => s.type === type)?.visible ?? true;
}

export async function setSectionVisibility(
	type: ContentType,
	visible: boolean
): Promise<SectionSettingRecord[]> {
	return replaceSectionSettingsFromGit({ [type]: visible }, true);
}

export async function replaceSectionSettingsFromGit(
	partial: Partial<Record<ContentType, boolean>>,
	mergeWithCurrent = false
): Promise<SectionSettingRecord[]> {
	await ensureInitialized();
	const current = mergeWithCurrent
		? await listSectionSettings()
		: CONTENT_TYPES.map((type) => ({ type, visible: true, updated_at: new Date().toISOString() }));
	const nextMap = defaultSectionVisibilityMap();
	for (const item of current) {
		nextMap[item.type] = item.visible;
	}
	for (const type of CONTENT_TYPES) {
		if (typeof partial[type] === 'boolean') {
			nextMap[type] = partial[type]!;
		}
	}

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		store.sectionSettings = nextMap;
		writeLocalStore(store);
		return listSectionSettings();
	}

	const db = getPool();
	for (const type of CONTENT_TYPES) {
		await db.query(
			`INSERT INTO section_settings (type, visible, updated_at)
			 VALUES ($1, $2, NOW())
			 ON CONFLICT (type) DO UPDATE SET visible = EXCLUDED.visible, updated_at = NOW()`,
			[type, nextMap[type]]
		);
	}
	return listSectionSettings();
}

// ============================================================================
// CMS Authoring Templates / Blueprints (cms-templates/*.md)
// ============================================================================

function mapPgCmsTemplate(row: Record<string, unknown>): CmsTemplateRecord {
	const type = normalizeContentType(row.type);
	return {
		id: Number(row.id),
		slug: String(row.slug),
		name: String(row.name),
		description: String(row.description ?? ''),
		type,
		topic: String(row.topic ?? DEFAULT_TOPICS[0]),
		tags: normalizeTags(row.tags),
		review_interval: parseReviewInterval(row.review_interval)?.normalized ?? null,
		license: (row.license ? String(row.license).trim() : '') || defaultLicenseForType(type),
		meta: normalizeContentMeta(row.meta),
		body_md: String(row.body_md ?? ''),
		created_at: new Date(String(row.created_at)).toISOString(),
		updated_at: new Date(String(row.updated_at)).toISOString()
	};
}

export async function listCmsTemplates(): Promise<CmsTemplateRecord[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		return [...(readLocalStore().cmsTemplates ?? [])].sort((a, b) =>
			a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'de', { sensitivity: 'base' })
		);
	}
	const res = await getPool().query('SELECT * FROM cms_templates ORDER BY type ASC, name ASC, id ASC');
	return res.rows.map(mapPgCmsTemplate);
}

export async function getCmsTemplateById(id: number): Promise<CmsTemplateRecord | null> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		return (readLocalStore().cmsTemplates ?? []).find((t) => t.id === id) ?? null;
	}
	const res = await getPool().query('SELECT * FROM cms_templates WHERE id = $1 LIMIT 1', [id]);
	return res.rows[0] ? mapPgCmsTemplate(res.rows[0]) : null;
}

export async function createCmsTemplate(input: CmsTemplateInput): Promise<CmsTemplateRecord> {
	await ensureInitialized();
	const name = input.name.trim().slice(0, 120);
	if (!name) throw new Error('Vorlagenname darf nicht leer sein');
	const type = normalizeContentType(input.type);
	const description = (input.description ?? '').trim().slice(0, 400);
	const topic = (input.topic ?? DEFAULT_TOPICS[0]).trim() || DEFAULT_TOPICS[0];
	const tags = normalizeTags(input.tags);
	const reviewInterval = parseReviewInterval(input.review_interval)?.normalized ?? null;
	const license = (input.license ?? '').trim() || defaultLicenseForType(type);
	const meta = normalizeContentMeta(input.meta);
	const bodyMd = String(input.body_md ?? '');
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const list = store.cmsTemplates ?? [];
		const existingSlugs = new Set(list.map((t) => t.slug));
		const baseSlug = input.slug?.trim() ? slugify(input.slug.trim()) : slugify(name);
		const slug = resolveUniqueSlug(baseSlug, existingSlugs, 'vorlage');
		const record: CmsTemplateRecord = {
			id: (store.nextTemplateId ?? 1),
			slug,
			name,
			description,
			type,
			topic,
			tags,
			review_interval: reviewInterval,
			license,
			meta,
			body_md: bodyMd,
			created_at: now,
			updated_at: now
		};
		store.nextTemplateId = record.id + 1;
		store.cmsTemplates = [...list, record];
		writeLocalStore(store);
		return record;
	}

	const db = getPool();
	const slugRows = await db.query<{ slug: string }>('SELECT slug FROM cms_templates');
	const existingSlugs = new Set(slugRows.rows.map((r) => r.slug));
	const baseSlug = input.slug?.trim() ? slugify(input.slug.trim()) : slugify(name);
	const slug = resolveUniqueSlug(baseSlug, existingSlugs, 'vorlage');
	const res = await db.query(
		`INSERT INTO cms_templates (slug, name, description, type, topic, tags, review_interval, license, meta, body_md)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
		 RETURNING *`,
		[slug, name, description, type, topic, tags, reviewInterval, license, JSON.stringify(meta), bodyMd]
	);
	return mapPgCmsTemplate(res.rows[0]);
}

export async function updateCmsTemplate(
	id: number,
	input: Partial<CmsTemplateInput>
): Promise<CmsTemplateRecord | null> {
	await ensureInitialized();
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const list = store.cmsTemplates ?? [];
		const idx = list.findIndex((t) => t.id === id);
		if (idx === -1) return null;
		const cur = list[idx];
		const nextName = input.name !== undefined ? input.name.trim().slice(0, 120) : cur.name;
		if (!nextName) throw new Error('Vorlagenname darf nicht leer sein');
		const nextType = input.type !== undefined ? normalizeContentType(input.type) : cur.type;
		const existingSlugs = new Set(list.filter((t) => t.id !== id).map((t) => t.slug));
		let nextSlug = cur.slug;
		if (input.slug !== undefined && input.slug.trim()) {
			nextSlug = resolveUniqueSlug(slugify(input.slug.trim()), existingSlugs, 'vorlage');
		}
		const updated: CmsTemplateRecord = {
			...cur,
			slug: nextSlug,
			name: nextName,
			description: input.description !== undefined ? input.description.trim().slice(0, 400) : cur.description,
			type: nextType,
			topic: input.topic !== undefined ? input.topic.trim() || DEFAULT_TOPICS[0] : cur.topic,
			tags: input.tags !== undefined ? normalizeTags(input.tags) : cur.tags,
			review_interval:
				input.review_interval !== undefined
					? parseReviewInterval(input.review_interval)?.normalized ?? null
					: cur.review_interval,
			license:
				input.license !== undefined
					? input.license.trim() || defaultLicenseForType(nextType)
					: cur.license,
			meta: input.meta !== undefined ? normalizeContentMeta(input.meta) : cur.meta,
			body_md: input.body_md !== undefined ? String(input.body_md) : cur.body_md,
			updated_at: now
		};
		list[idx] = updated;
		store.cmsTemplates = list;
		writeLocalStore(store);
		return updated;
	}

	const db = getPool();
	const curRes = await db.query('SELECT * FROM cms_templates WHERE id = $1 LIMIT 1', [id]);
	if (!curRes.rows[0]) return null;
	const cur = mapPgCmsTemplate(curRes.rows[0]);
	const nextName = input.name !== undefined ? input.name.trim().slice(0, 120) : cur.name;
	if (!nextName) throw new Error('Vorlagenname darf nicht leer sein');
	const nextType = input.type !== undefined ? normalizeContentType(input.type) : cur.type;
	let nextSlug = cur.slug;
	if (input.slug !== undefined && input.slug.trim()) {
		const slugRows = await db.query<{ slug: string }>('SELECT slug FROM cms_templates WHERE id <> $1', [id]);
		nextSlug = resolveUniqueSlug(
			slugify(input.slug.trim()),
			new Set(slugRows.rows.map((r) => r.slug)),
			'vorlage'
		);
	}
	const nextDesc = input.description !== undefined ? input.description.trim().slice(0, 400) : cur.description;
	const nextTopic = input.topic !== undefined ? input.topic.trim() || DEFAULT_TOPICS[0] : cur.topic;
	const nextTags = input.tags !== undefined ? normalizeTags(input.tags) : cur.tags;
	const nextInterval =
		input.review_interval !== undefined
			? parseReviewInterval(input.review_interval)?.normalized ?? null
			: cur.review_interval;
	const nextLicense =
		input.license !== undefined ? input.license.trim() || defaultLicenseForType(nextType) : cur.license;
	const nextMeta = input.meta !== undefined ? normalizeContentMeta(input.meta) : cur.meta;
	const nextBody = input.body_md !== undefined ? String(input.body_md) : cur.body_md;

	const res = await db.query(
		`UPDATE cms_templates
		 SET slug = $1, name = $2, description = $3, type = $4, topic = $5, tags = $6, review_interval = $7, license = $8, meta = $9::jsonb, body_md = $10, updated_at = NOW()
		 WHERE id = $11
		 RETURNING *`,
		[
			nextSlug,
			nextName,
			nextDesc,
			nextType,
			nextTopic,
			nextTags,
			nextInterval,
			nextLicense,
			JSON.stringify(nextMeta),
			nextBody,
			id
		]
	);
	return res.rows[0] ? mapPgCmsTemplate(res.rows[0]) : null;
}

export async function deleteCmsTemplate(id: number): Promise<boolean> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const list = store.cmsTemplates ?? [];
		const next = list.filter((t) => t.id !== id);
		if (next.length === list.length) return false;
		store.cmsTemplates = next;
		writeLocalStore(store);
		return true;
	}
	const res = await getPool().query('DELETE FROM cms_templates WHERE id = $1', [id]);
	return (res.rowCount ?? 0) > 0;
}

export async function seedDefaultCmsTemplatesIfEmpty(): Promise<CmsTemplateRecord[]> {
	await ensureInitialized();
	const current = await listCmsTemplates();
	if (current.length > 0) return current;
	const created: CmsTemplateRecord[] = [];
	for (const tpl of DEFAULT_CMS_TEMPLATES) {
		created.push(await createCmsTemplate(tpl));
	}
	return created;
}
