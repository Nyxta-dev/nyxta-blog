import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPostById } from '#lib/server/db';
import { runSiteCheck } from '#lib/server/siteCheck';

/** Without `post` all posts, with `published=1` only the published ones. */
export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const rawId = url.searchParams.get('post');
	const postId = rawId === null ? undefined : Number(rawId);
	if (postId !== undefined && !(Number.isInteger(postId) && (await getPostById(postId)))) {
		error(404, 'Beitrag nicht gefunden');
	}
	const onlyPublished = url.searchParams.get('published') === '1';
	return json(await runSiteCheck({ postId, onlyPublished }), {
		headers: { 'Cache-Control': 'private, no-store' }
	});
};
