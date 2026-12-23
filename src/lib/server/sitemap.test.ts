import { describe, expect, it } from 'vitest';
import type { Post } from './db';
import { buildRobotsTxt, buildSitemapXml } from './sitemap';

function makePost(overrides: Partial<Post>): Post {
	return {
		id: 1,
		issue_number: 1,
		slug: 'crowdsec-waf-hetzner-proxy-wireguard',
		title: 'Eigene WAF mit CrowdSec',
		type: 'beitrag',
		excerpt: 'Kurzfassung',
		body_md: 'Inhalt',
		topic: 'Netzwerk',
		tags: [],
		folder_id: null,
		cover_image: null,
		cover_caption: null,
		author_name: 'Cedric Selkmann',
		author_handle: 'cedric',
		status: 'published',
		reviewed_at: '2026-12-06',
		review_interval: '12m',
		license: 'CC-BY-SA-4.0',
		related: [],
		sources: [],
		ai_assist: null,
		meta: {},
		published_at: '2026-12-01T10:00:00.000Z',
		created_at: '2026-12-01T09:00:00.000Z',
		updated_at: '2026-12-06T12:00:00.000Z',
		...overrides
	};
}

describe('sitemap.xml & robots.txt', () => {
	it('includes static public pages and published posts with ISO lastmod, excluding drafts', () => {
		const xml = buildSitemapXml('https://nyxta.dev/', [
			makePost({ id: 1, slug: 'crowdsec-waf-hetzner-proxy-wireguard' }),
			makePost({
				id: 2,
				slug: 'geheimer-entwurf',
				status: 'draft',
				updated_at: '2026-12-06T18:00:00.000Z'
			})
		]);

		expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
		expect(xml).toContain('<loc>https://nyxta.dev/</loc>');
		expect(xml).toContain('<loc>https://nyxta.dev/about</loc>');
		expect(xml).toContain('<loc>https://nyxta.dev/kontakt</loc>');
		expect(xml.split('<loc>https://nyxta.dev/tabletop-uebung</loc>')).toHaveLength(2);
		expect(xml).toContain('<loc>https://nyxta.dev/impressum</loc>');
		expect(xml).toContain('<loc>https://nyxta.dev/datenschutz</loc>');
		expect(xml).toContain('<loc>https://nyxta.dev/posts/crowdsec-waf-hetzner-proxy-wireguard</loc>');
		expect(xml).toContain('<lastmod>2026-12-06T12:00:00.000Z</lastmod>');
		expect(xml).not.toContain('geheimer-entwurf');
		expect(xml).not.toContain('/cms');
	});

	it('generates robots.txt disallowing CMS, API, and analytics routes and pointing to sitemap.xml', () => {
		const txt = buildRobotsTxt('https://nyxta.dev/');
		expect(txt).toContain('User-agent: *');
		expect(txt).toContain('Allow: /');
		expect(txt).toContain('Disallow: /cms');
		expect(txt).toContain('Disallow: /api/');
		expect(txt).toContain('Disallow: /stats/');
		expect(txt).toContain('Sitemap: https://nyxta.dev/sitemap.xml');
	});
});
