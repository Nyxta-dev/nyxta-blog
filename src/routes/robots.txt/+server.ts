import type { RequestHandler } from './$types';
import { buildRobotsTxt } from '#lib/server/sitemap';

export const GET: RequestHandler = async () => {
	const siteUrl = process.env.PUBLIC_SITE_URL || 'https://nyxta.dev';
	const body = buildRobotsTxt(siteUrl);

	return new Response(body, {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=3600'
		}
	});
};
