import { describe, expect, it } from 'vitest';
import { SECTION_CONFIGS } from './contentModel';
import { jsonLdScript, pageSchema } from './structuredData';

const baseUrl = 'https://nyxta.dev';
const article = {
	baseUrl,
	canonicalUrl: baseUrl + '/posts/beispiel',
	title: 'Beispiel',
	description: 'Ein kurzer Überblick',
	section: SECTION_CONFIGS.beitrag,
	byline: { author: 'Test', published: '2026-01-03T11:00:00.000Z' }
};

describe('structured data for public pages', () => {
	it('identifies the canonical home page and skips pages without a public section', () => {
		expect(pageSchema({ ...article, section: undefined, canonicalUrl: baseUrl + '/' })).toMatchObject({
			'@type': 'WebSite', name: 'nyxta.dev', url: baseUrl + '/'
		});
		expect(pageSchema({ ...article, section: undefined })).toBeNull();
	});

	it('uses the visible byline and canonical URLs and keeps the image optional', () => {
		const image = baseUrl + '/uploads/diagram.svg';
		expect(pageSchema({ ...article, image })).toMatchObject({
			'@graph': [
				{
					'@type': 'BlogPosting',
					author: { '@type': 'Person', name: article.byline.author },
					datePublished: article.byline.published,
					headline: article.title,
					url: article.canonicalUrl,
					image
				},
				{
					'@type': 'BreadcrumbList',
					itemListElement: [
						{ position: 1, item: baseUrl + '/' },
						{ position: 2, name: 'Beiträge', item: baseUrl + '/posts' },
						{ position: 3, name: article.title, item: article.canonicalUrl }
					]
				}
			]
		});
		expect(JSON.stringify(pageSchema(article))).not.toContain('"image"');
	});

	it('uses the matching public profile without inventing a URL for unknown authors', () => {
		const authorUrl = 'https://example.org/profile/test';
		const byline = { ...article.byline, authorUrl };
		expect(pageSchema({ ...article, byline })).toMatchObject({
			'@graph': [{ author: { '@type': 'Person', name: 'Test', url: authorUrl } }, {}]
		});
		expect(JSON.parse(JSON.stringify(pageSchema(article)))['@graph'][0].author).toEqual({
			'@type': 'Person', name: 'Test'
		});
	});

	it('only adds breadcrumbs to overviews and non-blog entries', () => {
		const overview = pageSchema({ ...article, byline: undefined, canonicalUrl: baseUrl + '/posts' });
		expect(overview).toMatchObject({ '@type': 'BreadcrumbList' });
		expect(overview).toHaveProperty('itemListElement.length', 2);
		expect(pageSchema({ ...article, section: SECTION_CONFIGS.glossar, canonicalUrl: baseUrl + '/glossar/soc' }))
			.toMatchObject({ '@type': 'BreadcrumbList' });
	});

	it('keeps script-like text inert and round-trips the title', () => {
		const title = '</ScRiPt><script>alert("x")</script> & „SOC“';
		const schema = pageSchema({ ...article, title })!;
		const html = jsonLdScript(schema);
		expect(html.match(/<\/?script/gi)).toHaveLength(2);
		const json = html.slice(html.indexOf('>') + 1, html.lastIndexOf('<'));
		expect(JSON.parse(json)['@graph'][0].headline).toBe(title);
	});
});
