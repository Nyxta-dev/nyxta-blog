import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getPostBySlug, listDrawingUploadSummaries, listPublishedPosts } from '#lib/server/db';
import { estimateReadingMinutes, renderMarkdownWithHeadings } from '#lib/server/markdown';

export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
	const includeDrafts = Boolean(locals.session);
	const post = await getPostBySlug(params.slug, includeDrafts);
	if (!post) {
		error(404, 'Beitrag nicht gefunden');
	}
	if (post.status !== 'published') {
		setHeaders({ 'Cache-Control': 'private, no-store' });
	}

	const [allPublished, drawingUploads] = await Promise.all([
		listPublishedPosts(),
		listDrawingUploadSummaries()
	]);
	const drawingUploadUrls = new Set(drawingUploads.map((u) => u.url));

	const idx = allPublished.findIndex((p) => p.slug === post.slug);
	const newerPost = idx > 0 ? allPublished[idx - 1] : null;
	const olderPost = idx >= 0 && idx < allPublished.length - 1 ? allPublished[idx + 1] : null;
	const rendered = renderMarkdownWithHeadings(post.body_md, { drawingUploadUrls });

	return {
		post: {
			...post,
			coverIsDrawing: Boolean(post.cover_image && drawingUploadUrls.has(post.cover_image)),
			readingMinutes: estimateReadingMinutes(post.body_md),
			bodyHtml: rendered.html,
			headings: rendered.headings
		},
		newerPost,
		olderPost
	};
};
