import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import { INITIAL_SEED_POSTS } from './seed';
import { isValidSlug, slugify } from '#lib/slug';

const { Pool } = pg;

export interface Post {
	id: number;
	issue_number: number | null;
	slug: string;
	title: string;
	excerpt: string;
	body_md: string;
	topic: string;
	cover_image: string | null;
	cover_caption: string | null;
	author_name: string;
	author_handle: string;
	status: 'draft' | 'published';
	published_at: string | null;
	created_at: string;
	updated_at: string;
}

export interface PostInput {
	slug?: string;
	title: string;
	excerpt: string;
	body_md: string;
	topic: string;
	cover_image?: string | null;
	cover_caption?: string | null;
	author_name: string;
	author_handle: string;
	status: 'draft' | 'published';
}

export interface UploadRecord {
	id: string;
	filename: string;
	mime_type: string;
	data: Buffer;
	created_by: string;
	created_at: string;
}

export interface SessionRecord {
	id: string;
	author_name: string;
	author_handle: string;
	author_email: string;
	auth_source: 'oidc' | 'local';
	expires_at: string;
}

export interface TopicCount {
	topic: string;
	count: number;
}

interface LocalStoreFile {
	nextPostId: number;
	nextIssueNumber: number;
	posts: Post[];
	uploads: Array<Omit<UploadRecord, 'data'> & { data_base64: string }>;
	sessions: SessionRecord[];
}

let pool: pg.Pool | null = null;
let initialized = false;
let initPromise: Promise<void> | null = null;

export function getDbMode(): 'postgres' | 'local' {
	return process.env.DATABASE_URL ? 'postgres' : 'local';
}

function getLocalStorePath(): string {
	return process.env.LOCAL_DATA_PATH || path.resolve(process.cwd(), 'data', 'store.json');
}

function readLocalStore(): LocalStoreFile {
	const filePath = getLocalStorePath();
	if (!fs.existsSync(filePath)) {
		const now = new Date().toISOString();
		const seeded: Post[] = INITIAL_SEED_POSTS.map((p, idx) => ({
			id: idx + 1,
			issue_number: p.issue_number,
			slug: p.slug,
			title: p.title,
			excerpt: p.excerpt,
			body_md: p.body_md,
			topic: p.topic,
			cover_image: p.cover_image,
			cover_caption: p.cover_caption,
			author_name: p.author_name,
			author_handle: p.author_handle,
			status: p.status,
			published_at: p.published_at,
			created_at: now,
			updated_at: now
		}));
		const initial: LocalStoreFile = {
			nextPostId: seeded.length + 1,
			nextIssueNumber: seeded.length + 1,
			posts: seeded,
			uploads: [],
			sessions: []
		};
		writeLocalStore(initial);
		return initial;
	}
	return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as LocalStoreFile;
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
			CREATE TABLE IF NOT EXISTS posts (
				id SERIAL PRIMARY KEY,
				issue_number INT UNIQUE,
				slug TEXT UNIQUE NOT NULL,
				title TEXT NOT NULL,
				excerpt TEXT NOT NULL DEFAULT '',
				body_md TEXT NOT NULL DEFAULT '',
				topic TEXT NOT NULL DEFAULT 'Notizen',
				cover_image TEXT,
				cover_caption TEXT,
				author_name TEXT NOT NULL,
				author_handle TEXT NOT NULL,
				status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
				published_at TIMESTAMPTZ,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			CREATE TABLE IF NOT EXISTS uploads (
				id TEXT PRIMARY KEY,
				filename TEXT NOT NULL,
				mime_type TEXT NOT NULL,
				data BYTEA NOT NULL,
				created_by TEXT NOT NULL,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);

			CREATE TABLE IF NOT EXISTS sessions (
				id TEXT PRIMARY KEY,
				author_name TEXT NOT NULL,
				author_handle TEXT NOT NULL,
				author_email TEXT NOT NULL,
				auth_source TEXT NOT NULL,
				expires_at TIMESTAMPTZ NOT NULL
			);

			CREATE INDEX IF NOT EXISTS idx_posts_status_pub ON posts (status, published_at DESC);
			CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);
		`);

		const countRes = await db.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM posts');
		if (Number(countRes.rows[0]?.count || '0') === 0 && process.env.DISABLE_SEED !== 'true') {
			for (const p of INITIAL_SEED_POSTS) {
				await db.query(
					`INSERT INTO posts
						(issue_number, slug, title, excerpt, body_md, topic, cover_image, cover_caption, author_name, author_handle, status, published_at)
					 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
					 ON CONFLICT (slug) DO NOTHING`,
					[
						p.issue_number,
						p.slug,
						p.title,
						p.excerpt,
						p.body_md,
						p.topic,
						p.cover_image,
						p.cover_caption,
						p.author_name,
						p.author_handle,
						p.status,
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

function mapPgPost(row: Record<string, unknown>): Post {
	return {
		id: Number(row.id),
		issue_number: row.issue_number === null || row.issue_number === undefined ? null : Number(row.issue_number),
		slug: String(row.slug),
		title: String(row.title),
		excerpt: String(row.excerpt ?? ''),
		body_md: String(row.body_md ?? ''),
		topic: String(row.topic ?? 'Notizen'),
		cover_image: row.cover_image ? String(row.cover_image) : null,
		cover_caption: row.cover_caption ? String(row.cover_caption) : null,
		author_name: String(row.author_name),
		author_handle: String(row.author_handle),
		status: row.status === 'published' ? 'published' : 'draft',
		published_at: row.published_at ? new Date(String(row.published_at)).toISOString() : null,
		created_at: new Date(String(row.created_at)).toISOString(),
		updated_at: new Date(String(row.updated_at)).toISOString()
	};
}

export async function checkDatabaseHealth(): Promise<boolean> {
	await ensureInitialized();
	if (getDbMode() === 'local') return true;
	await getPool().query('SELECT 1');
	return true;
}

export async function listPublishedPosts(topic?: string): Promise<Post[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		return store.posts
			.filter((p) => p.status === 'published' && (!topic || p.topic === topic))
			.sort((a, b) => (b.issue_number ?? 0) - (a.issue_number ?? 0));
	}

	const res = topic
		? await getPool().query(
				`SELECT * FROM posts WHERE status = 'published' AND topic = $1 ORDER BY issue_number DESC NULLS LAST, published_at DESC`,
				[topic]
			)
		: await getPool().query(
				`SELECT * FROM posts WHERE status = 'published' ORDER BY issue_number DESC NULLS LAST, published_at DESC`
			);
	return res.rows.map(mapPgPost);
}

export async function listAllPosts(): Promise<Post[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		return [...store.posts].sort((a, b) => {
			if (a.status !== b.status) return a.status === 'draft' ? -1 : 1;
			return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
		});
	}

	const res = await getPool().query(
		`SELECT * FROM posts ORDER BY CASE WHEN status = 'draft' THEN 0 ELSE 1 END, updated_at DESC`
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

export async function getPostById(id: number): Promise<Post | null> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const store = readLocalStore();
		return store.posts.find((p) => p.id === id) ?? null;
	}
	const res = await getPool().query('SELECT * FROM posts WHERE id = $1 LIMIT 1', [id]);
	return res.rows[0] ? mapPgPost(res.rows[0]) : null;
}

export async function listTopics(): Promise<TopicCount[]> {
	await ensureInitialized();
	if (getDbMode() === 'local') {
		const counts = new Map<string, number>();
		for (const p of readLocalStore().posts) {
			if (p.status !== 'published') continue;
			counts.set(p.topic, (counts.get(p.topic) || 0) + 1);
		}
		return [...counts.entries()]
			.map(([topic, count]) => ({ topic, count }))
			.sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic, 'de'));
	}

	const res = await getPool().query<{ topic: string; count: string }>(
		`SELECT topic, COUNT(*)::text AS count FROM posts WHERE status = 'published' GROUP BY topic ORDER BY COUNT(*) DESC, topic ASC`
	);
	return res.rows.map((r) => ({ topic: r.topic, count: Number(r.count) }));
}

function resolveUniqueSlug(baseSlug: string, existingSlugs: Set<string>): string {
	let candidate = isValidSlug(baseSlug) ? baseSlug : slugify(baseSlug) || `beitrag-${Date.now()}`;
	if (!existingSlugs.has(candidate)) return candidate;
	let suffix = 2;
	while (existingSlugs.has(`${candidate}-${suffix}`)) suffix++;
	return `${candidate}-${suffix}`;
}

export async function createPost(input: PostInput): Promise<Post> {
	await ensureInitialized();
	const rawSlug = input.slug?.trim() ? slugify(input.slug) : slugify(input.title);
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const existing = new Set(store.posts.map((p) => p.slug));
		const slug = resolveUniqueSlug(rawSlug, existing);
		const isPub = input.status === 'published';
		const issueNumber = isPub ? store.nextIssueNumber++ : null;
		const post: Post = {
			id: store.nextPostId++,
			issue_number: issueNumber,
			slug,
			title: input.title.trim() || 'Ohne Titel',
			excerpt: input.excerpt.trim(),
			body_md: input.body_md,
			topic: input.topic.trim() || 'Notizen',
			cover_image: input.cover_image?.trim() || null,
			cover_caption: input.cover_caption?.trim() || null,
			author_name: input.author_name,
			author_handle: input.author_handle,
			status: input.status,
			published_at: isPub ? now : null,
			created_at: now,
			updated_at: now
		};
		store.posts.push(post);
		writeLocalStore(store);
		return post;
	}

	const db = getPool();
	const slugsRes = await db.query<{ slug: string }>('SELECT slug FROM posts');
	const slug = resolveUniqueSlug(rawSlug, new Set(slugsRes.rows.map((r) => r.slug)));
	const isPub = input.status === 'published';
	let issueNumber: number | null = null;
	if (isPub) {
		const maxRes = await db.query<{ next_num: number }>('SELECT COALESCE(MAX(issue_number), 0) + 1 AS next_num FROM posts');
		issueNumber = Number(maxRes.rows[0]?.next_num || 1);
	}

	const res = await db.query(
		`INSERT INTO posts
			(issue_number, slug, title, excerpt, body_md, topic, cover_image, cover_caption, author_name, author_handle, status, published_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
		 RETURNING *`,
		[
			issueNumber,
			slug,
			input.title.trim() || 'Ohne Titel',
			input.excerpt.trim(),
			input.body_md,
			input.topic.trim() || 'Notizen',
			input.cover_image?.trim() || null,
			input.cover_caption?.trim() || null,
			input.author_name,
			input.author_handle,
			input.status,
			isPub ? now : null
		]
	);
	return mapPgPost(res.rows[0]);
}

export async function updatePost(id: number, input: Partial<PostInput>): Promise<Post | null> {
	await ensureInitialized();
	const current = await getPostById(id);
	if (!current) return null;

	const nextStatus = input.status ?? current.status;
	const becomingPublished = nextStatus === 'published' && current.status !== 'published';
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		const idx = store.posts.findIndex((p) => p.id === id);
		if (idx === -1) return null;
		const existing = new Set(store.posts.filter((p) => p.id !== id).map((p) => p.slug));
		const nextSlug = input.slug ? resolveUniqueSlug(slugify(input.slug), existing) : current.slug;
		const issueNumber =
			current.issue_number ?? (becomingPublished ? store.nextIssueNumber++ : null);

		const updated: Post = {
			...current,
			slug: nextSlug,
			title: input.title !== undefined ? input.title.trim() || 'Ohne Titel' : current.title,
			excerpt: input.excerpt !== undefined ? input.excerpt.trim() : current.excerpt,
			body_md: input.body_md !== undefined ? input.body_md : current.body_md,
			topic: input.topic !== undefined ? input.topic.trim() || 'Notizen' : current.topic,
			cover_image: input.cover_image !== undefined ? input.cover_image?.trim() || null : current.cover_image,
			cover_caption: input.cover_caption !== undefined ? input.cover_caption?.trim() || null : current.cover_caption,
			author_name: input.author_name ?? current.author_name,
			author_handle: input.author_handle ?? current.author_handle,
			status: nextStatus,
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
		const slugsRes = await db.query<{ slug: string }>('SELECT slug FROM posts WHERE id <> $1', [id]);
		nextSlug = resolveUniqueSlug(slugify(input.slug), new Set(slugsRes.rows.map((r) => r.slug)));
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
			excerpt = $3,
			body_md = $4,
			topic = $5,
			cover_image = $6,
			cover_caption = $7,
			status = $8,
			issue_number = $9,
			published_at = $10,
			updated_at = NOW()
		 WHERE id = $11
		 RETURNING *`,
		[
			nextSlug,
			input.title !== undefined ? input.title.trim() || 'Ohne Titel' : current.title,
			input.excerpt !== undefined ? input.excerpt.trim() : current.excerpt,
			input.body_md !== undefined ? input.body_md : current.body_md,
			input.topic !== undefined ? input.topic.trim() || 'Notizen' : current.topic,
			input.cover_image !== undefined ? input.cover_image?.trim() || null : current.cover_image,
			input.cover_caption !== undefined ? input.cover_caption?.trim() || null : current.cover_caption,
			nextStatus,
			issueNumber,
			nextStatus === 'published' ? current.published_at || now : current.published_at,
			id
		]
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
			writeLocalStore(store);
			return true;
		}
		return false;
	}
	const res = await getPool().query('DELETE FROM posts WHERE id = $1', [id]);
	return (res.rowCount ?? 0) > 0;
}

export async function saveUpload(filename: string, mimeType: string, data: Buffer, createdBy: string): Promise<string> {
	await ensureInitialized();
	const ext = path.extname(filename).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
	const id = `${crypto.randomBytes(10).toString('hex')}${ext}`;
	const now = new Date().toISOString();

	if (getDbMode() === 'local') {
		const store = readLocalStore();
		store.uploads.push({
			id,
			filename,
			mime_type: mimeType,
			data_base64: data.toString('base64'),
			created_by: createdBy,
			created_at: now
		});
		writeLocalStore(store);
		return id;
	}

	await getPool().query(
		`INSERT INTO uploads (id, filename, mime_type, data, created_by) VALUES ($1, $2, $3, $4, $5)`,
		[id, filename, mimeType, data, createdBy]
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
			created_at: found.created_at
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
		created_at: new Date(String(row.created_at)).toISOString()
	};
}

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
