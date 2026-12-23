import type { Post } from './db';
import { CONTENT_TYPES, SECTION_CONFIGS, contentUrlForItem, type ContentType } from '#lib/contentModel';

function escapeXml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

function toIsoDate(value: string | null | undefined): string | null {
	if (!value) return null;
	const ms = Date.parse(value);
	if (!Number.isFinite(ms)) return null;
	return new Date(ms).toISOString();
}

export function normalizeSiteUrl(raw?: string): string {
	return (raw || 'https://nyxta.dev').trim().replace(/\/+$/, '');
}

export function buildSitemapXml(
	siteUrl: string,
	posts: Post[],
	visibleTypes: readonly ContentType[] = CONTENT_TYPES
): string {
	const base = normalizeSiteUrl(siteUrl);
	const visibleSet = new Set<ContentType>(visibleTypes);
	const published = posts.filter((p) => p.status === 'published' && visibleSet.has(p.type));

	let latestIso: string | null = null;
	let latestMs = -Infinity;
	for (const post of published) {
		const iso = toIsoDate(post.updated_at || post.published_at || post.created_at);
		if (iso) {
			const ms = Date.parse(iso);
			if (ms > latestMs) {
				latestMs = ms;
				latestIso = iso;
			}
		}
	}

	const entries: Array<{ loc: string; lastmod?: string | null; changefreq: string; priority: string }> = [
		{ loc: `${base}/`, lastmod: latestIso, changefreq: 'weekly', priority: '1.0' },
		...visibleTypes.map((t) => ({
			loc: `${base}${SECTION_CONFIGS[t].path}`,
			lastmod: latestIso,
			changefreq: 'weekly',
			priority: '0.8'
		})),
		{ loc: `${base}/suche`, changefreq: 'weekly', priority: '0.7' },
		{ loc: `${base}/tabletop-uebung`, changefreq: 'monthly', priority: '0.7' },
		{ loc: `${base}/about`, changefreq: 'monthly', priority: '0.6' },
		{ loc: `${base}/kontakt`, changefreq: 'monthly', priority: '0.6' },
		{ loc: `${base}/partnerhinweise`, changefreq: 'yearly', priority: '0.3' },
		{ loc: `${base}/impressum`, changefreq: 'yearly', priority: '0.3' },
		{ loc: `${base}/datenschutz`, changefreq: 'yearly', priority: '0.3' }
	];

	for (const post of published) {
		entries.push({
			loc: `${base}${contentUrlForItem(post)}`,
			lastmod: toIsoDate(post.updated_at || post.published_at || post.created_at),
			changefreq: 'monthly',
			priority: '0.8'
		});
	}

	const urls = entries
		.map((entry) => {
			const lines = [`  <url>`, `    <loc>${escapeXml(entry.loc)}</loc>`];
			if (entry.lastmod) {
				lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
			}
			lines.push(`    <changefreq>${entry.changefreq}</changefreq>`);
			lines.push(`    <priority>${entry.priority}</priority>`);
			lines.push(`  </url>`);
			return lines.join('\n');
		})
		.join('\n');

	return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

export function buildRobotsTxt(siteUrl: string): string {
	const base = normalizeSiteUrl(siteUrl);
	return `User-agent: *
Allow: /
Disallow: /cms
Disallow: /api/
Disallow: /stats/

Sitemap: ${base}/sitemap.xml
`;
}
