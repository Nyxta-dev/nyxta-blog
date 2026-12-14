import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { toPublicSession } from '#lib/server/auth';
import { listAllPosts } from '#lib/server/db';
import {
	fetchAnalyticsDashboard,
	normalizeAnalyticsRange
} from '#lib/server/analyticsDashboard';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.session) {
		redirect(302, '/cms/login');
	}

	const range = normalizeAnalyticsRange(url.searchParams.get('range'));
	const demo = url.searchParams.get('demo') === '1';
	const initialQuery = (url.searchParams.get('q') || '').trim();
	const posts = await listAllPosts();

	const analytics = await fetchAnalyticsDashboard({
		range,
		posts,
		demo
	});

	const publishedCount = posts.filter((p) => p.status === 'published').length;
	const draftCount = posts.filter((p) => p.status === 'draft').length;
	const reviewCount = posts.filter((p) => p.status === 'review').length;

	return {
		session: toPublicSession(locals.session)!,
		analytics,
		initialQuery,
		libraryCounts: {
			total: posts.length,
			published: publishedCount,
			review: reviewCount,
			draft: draftCount
		}
	};
};
