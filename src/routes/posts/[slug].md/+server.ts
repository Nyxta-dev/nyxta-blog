import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPostBySlug } from '#lib/server/db';
import { formatPostAsMarkdown, markdownResponse } from '#lib/server/agentMarkdown';

export const GET: RequestHandler = async ({ params, locals }) => {
	const includeDrafts = Boolean(locals.session);
	const post = await getPostBySlug(params.slug, includeDrafts);
	if (!post) {
		error(404, 'Beitrag nicht gefunden');
	}
	return markdownResponse(formatPostAsMarkdown(post), {
		'Cache-Control': post.status === 'published' ? 'public, max-age=120' : 'private, no-store'
	});
};
