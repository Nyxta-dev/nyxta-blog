import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	return {
		session: locals.session,
		site: {
			url: process.env.PUBLIC_SITE_URL || 'https://nyxta.dev',
			portalUrl: process.env.PUBLIC_PORTAL_URL || 'https://portal.nyxta.dev',
			repoUrl: process.env.PUBLIC_REPO_URL || 'https://github.com/Nyxta-dev/nyxta-blog'
		}
	};
};
