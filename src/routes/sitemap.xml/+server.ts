import type { RequestHandler } from './$types';
import { listPublishedPosts } from '#lib/server/db';
import { buildSitemapXml } from '#lib/server/sitemap';

export const GET: RequestHandler = async () => {
	const siteUrl = process.env.PUBLIC_SITE_URL || 'https://nyxta.dev';
	const posts = await listPublishedPosts();
	const xml = buildSitemapXml(siteUrl, posts);

	return new Response(xml, {
		headers: {
			'Content-Type': 'application/xml; charset=utf-8',
			'Cache-Control': 'public, max-age=300'
		}
	});
};
