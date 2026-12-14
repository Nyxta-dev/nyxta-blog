import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listAllPosts } from '#lib/server/db';
import { fetchCmsArticleStats } from '#lib/server/analyticsDashboard';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.session) {
		return json({ error: 'Anmeldung erforderlich' }, { status: 401 });
	}

	const forceRefresh = url.searchParams.get('refresh') === '1';
	const posts = await listAllPosts();
	const payload = await fetchCmsArticleStats({
		posts,
		forceRefresh
	});

	return json(payload, {
		headers: {
			'Cache-Control': 'private, no-store'
		}
	});
};
