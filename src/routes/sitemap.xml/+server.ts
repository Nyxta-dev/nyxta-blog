import type { RequestHandler } from './$types';
import { getVisibleContentTypes, listPublishedPosts } from '#lib/server/db';
import { buildSitemapXml } from '#lib/server/sitemap';

export const GET: RequestHandler = async () => {
	const siteUrl = process.env.PUBLIC_SITE_URL || 'https://nyxta.dev';
	const [posts, visibleTypes] = await Promise.all([listPublishedPosts(), getVisibleContentTypes()]);
	const xml = buildSitemapXml(siteUrl, posts, visibleTypes);

	return new Response(xml, {
		headers: {
			'Content-Type': 'application/xml; charset=utf-8',
			'Cache-Control': 'public, max-age=300'
		}
	});
};
