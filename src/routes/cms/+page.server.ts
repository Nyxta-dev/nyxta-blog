import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { listAllPosts } from '$lib/server/db';
import { renderMarkdown } from '$lib/server/markdown';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.session) {
		redirect(302, '/cms/login');
	}

	const posts = await listAllPosts();
	const requestedId = Number.parseInt(url.searchParams.get('id') || '', 10);
	const initialPost =
		posts.find((p) => p.id === requestedId) ?? posts[0] ?? null;

	return {
		session: locals.session,
		posts,
		initialSelectedId: initialPost?.id ?? null,
		initialPreviewHtml: initialPost ? renderMarkdown(initialPost.body_md) : ''
	};
};
