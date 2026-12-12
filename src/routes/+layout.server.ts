import type { LayoutServerLoad } from './$types';
import { getPublicAnalyticsConfig, requestDeclinesTracking } from '#lib/server/analytics';
import { toPublicSession } from '#lib/server/auth';
import { getVisibleContentTypes } from '#lib/server/db';

export const load: LayoutServerLoad = async ({ locals, request }) => {
	const visibleSections = await getVisibleContentTypes();
	return {
		session: toPublicSession(locals.session),
		visibleSections,
		analytics: getPublicAnalyticsConfig({
			declined: requestDeclinesTracking(request.headers),
			isAuthenticated: Boolean(locals.session)
		}),
		site: {
			url: process.env.PUBLIC_SITE_URL || 'https://nyxta.dev',
			portalUrl: process.env.PUBLIC_PORTAL_URL || 'https://portal.nyxta.dev',
			repoUrl: process.env.PUBLIC_REPO_URL || 'https://github.com/Nyxta-dev/nyxta-blog'
		}
	};
};
