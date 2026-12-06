import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createPost, listAllPosts } from '#lib/server/db';
import { sanitizeCoverImageUrl } from '#lib/server/security';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const posts = await listAllPosts();
	return json({ posts });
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
	const coverImage = sanitizeCoverImageUrl(body.cover_image);
	const coverCaption = typeof body.cover_caption === 'string' ? body.cover_caption : null;
	const status = body.status === 'published' ? 'published' : 'draft';

	const post = await createPost({
		slug,
		title,
		excerpt,
		body_md: bodyMd,
		topic,
		cover_image: coverImage,
		cover_caption: coverCaption,
		author_name: locals.session.author_name,
		author_handle: locals.session.author_handle,
		status
	});

	return json({ post }, { status: 201 });
};
