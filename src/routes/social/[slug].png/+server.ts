import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { findPost } from '#lib/server/contentPage';
import { isSectionVisible } from '#lib/server/db';
import { localSvgCoverId } from '#lib/server/security';
import { socialImage } from '#lib/server/socialImage';

export const GET: RequestHandler = async ({ params }) => {
	// Ignore sessions and arbitrary image URLs. Never render drafts, revision previews
	// or uploads which are not the current cover of a public page.
	const post = await findPost(params.slug, false);
	const id = localSvgCoverId(post?.cover_image);
	if (!post || !id || !(await isSectionVisible(post.type))) error(404, 'Vorschau nicht gefunden');

	const png = await socialImage(id);
	if (!png) {
		return new Response(null, {
			status: 302,
			headers: { Location: '/og-default.png', 'Cache-Control': 'no-store' }
		});
	}
	return new Response(new Uint8Array(png), {
		headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' }
	});
};
