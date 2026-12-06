import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createPost, listAllPosts, listFolders } from '#lib/server/db';
import { sanitizeCoverImageUrl } from '#lib/server/security';
import { getGitSyncStatus, syncPostToGit } from '#lib/server/gitSync';
import { normalizeTags } from '#lib/tags';

function parseFolderId(raw: unknown): number | null {
	if (raw === null || raw === undefined || raw === '') return null;
	const n = Number.parseInt(String(raw), 10);
	return Number.isFinite(n) && n > 0 ? n : null;
}

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const [posts, folders] = await Promise.all([listAllPosts(), listFolders()]);
	return json({ posts, folders, gitSync: getGitSyncStatus() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Ungültiges JSON');
	}
	const title = String(body.title ?? '').trim() || 'Neuer Entwurf';
	const slug = typeof body.slug === 'string' ? body.slug : '';
	const excerpt = String(body.excerpt ?? '');
	const bodyMd = String(body.body_md ?? '');
	const topic = String(body.topic ?? 'Notizen');
	const tags = normalizeTags(body.tags);
	const folderId = parseFolderId(body.folder_id);
	const coverImage = sanitizeCoverImageUrl(body.cover_image);
	const coverCaption = typeof body.cover_caption === 'string' ? body.cover_caption : null;
	const status = body.status === 'published' ? 'published' : 'draft';

	const post = await createPost({
		slug,
		title,
		excerpt,
		body_md: bodyMd,
		topic,
		tags,
		folder_id: folderId,
		cover_image: coverImage,
		cover_caption: coverCaption,
		author_name: locals.session.author_name,
		author_handle: locals.session.author_handle,
		status
	});

	const folders = await listFolders();
	const gitSync = await syncPostToGit(post, folders, { actor: locals.session.author_handle });

	return json({ post, gitSync, gitSyncStatus: getGitSyncStatus() }, { status: 201 });
};
