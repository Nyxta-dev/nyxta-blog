import type { LayoutServerLoad } from './$types';
import { getPublicAnalyticsConfig, requestDeclinesTracking } from '#lib/server/analytics';
import { toPublicSession } from '#lib/server/auth';

export const load: LayoutServerLoad = async ({ locals, request }) => {
	return {
		session: toPublicSession(locals.session),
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
