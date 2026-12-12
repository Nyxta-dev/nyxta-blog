import type { RequestHandler } from './$types';
import { getVisibleContentTypes, listPublishedPosts } from '#lib/server/db';
import { contentUrlForItem } from '#lib/contentModel';

function escapeXml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

export const GET: RequestHandler = async () => {
	const siteUrl = (process.env.PUBLIC_SITE_URL || 'https://nyxta.dev').replace(/\/+$/, '');
	const [rawPosts, visibleTypes] = await Promise.all([listPublishedPosts(), getVisibleContentTypes()]);
	const visibleSet = new Set(visibleTypes);
	const posts = rawPosts.filter((p) => visibleSet.has(p.type));

	const items = posts
		.map((post) => {
			const link = `${siteUrl}${contentUrlForItem(post)}`;
			const pubDate = new Date(post.published_at || post.created_at).toUTCString();
			const extraCategories = (post.tags || [])
				.map((tag) => `\n      <category>${escapeXml(tag)}</category>`)
				.join('');
			return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${pubDate}</pubDate>
      <category>${escapeXml(post.topic)}</category>${extraCategories}
      <description>${escapeXml(post.excerpt || post.meta?.short || post.title)}</description>
    </item>`;
		})
		.join('\n');

	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>nyxta.dev</title>
    <link>${escapeXml(siteUrl)}</link>
    <description>Wissenssammlung für Security-Spezialisten von Cedric und Tom: SIEM, SOC, Erkennungsregeln, Ingest-Pipelines, Use Cases und Sicherheitsprozesse.</description>
    <language>de</language>
    <atom:link href="${escapeXml(siteUrl)}/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

	return new Response(xml, {
		headers: {
			'Content-Type': 'application/rss+xml; charset=utf-8',
			'Cache-Control': 'public, max-age=300'
		}
	});
};
