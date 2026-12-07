import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listAllPosts } from '#lib/server/db';
import {
	fetchAnalyticsDashboard,
	normalizeAnalyticsRange
} from '#lib/server/analyticsDashboard';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.session) {
		return json({ error: 'Anmeldung erforderlich' }, { status: 401 });
	}

	const range = normalizeAnalyticsRange(url.searchParams.get('range'));
	const demo = url.searchParams.get('demo') === '1';
	const posts = await listAllPosts();

	const payload = await fetchAnalyticsDashboard({
		range,
		posts,
		demo
	});

	return json(payload, {
		headers: {
			'Cache-Control': 'private, no-store'
		}
	});
};
