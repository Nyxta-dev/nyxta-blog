import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getPostBySlug, listPublishedPosts } from '#lib/server/db';
import { estimateReadingMinutes, renderMarkdown } from '#lib/server/markdown';

export const load: PageServerLoad = async ({ params, locals }) => {
	const includeDrafts = Boolean(locals.session);
	const post = await getPostBySlug(params.slug, includeDrafts);
	if (!post) {
		error(404, 'Beitrag nicht gefunden');
	}

	const allPublished = await listPublishedPosts();
	const idx = allPublished.findIndex((p) => p.slug === post.slug);
	const newerPost = idx > 0 ? allPublished[idx - 1] : null;
	const olderPost = idx >= 0 && idx < allPublished.length - 1 ? allPublished[idx + 1] : null;

	return {
		post: {
			...post,
			readingMinutes: estimateReadingMinutes(post.body_md),
			bodyHtml: renderMarkdown(post.body_md)
		},
		newerPost,
		olderPost
	};
};
