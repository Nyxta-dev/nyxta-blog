import type { SectionConfig } from './contentModel';

export interface ArticleByline {
	author: string;
	authorUrl?: string;
	published: string | null;
	modified?: string;
}

interface PageMetadata {
	baseUrl: string;
	canonicalUrl: string;
	title: string;
	description: string;
	image?: string;
	section?: SectionConfig;
	byline?: ArticleByline;
}

export function pageSchema({ baseUrl, canonicalUrl, title, description, image, section, byline }: PageMetadata) {
	const home = `${baseUrl}/`;
	const context = 'https://schema.org';
	if (canonicalUrl === home) {
		return { '@context': context, '@type': 'WebSite', name: 'nyxta.dev', url: home, inLanguage: 'de' };
	}
	if (!section) return null;

	const trail = [
		{ name: 'nyxta.dev', item: home },
		{ name: section.label, item: baseUrl + section.path }
	];
	if (canonicalUrl !== baseUrl + section.path) trail.push({ name: title, item: canonicalUrl });
	const breadcrumbs = {
		'@type': 'BreadcrumbList',
		itemListElement: trail.map((entry, index) => ({
			'@type': 'ListItem', position: index + 1, ...entry
		}))
	};

	if (section.type !== 'beitrag' || !byline) return { '@context': context, ...breadcrumbs };
	return {
		'@context': context,
		'@graph': [
			{
				'@type': 'BlogPosting',
				url: canonicalUrl,
				mainEntityOfPage: canonicalUrl,
				headline: title,
				description,
				inLanguage: 'de',
				author: byline.author.trim() ? { '@type': 'Person', name: byline.author, url: byline.authorUrl } : undefined,
				datePublished: byline.published || undefined,
				dateModified: byline.modified,
				image
			},
			breadcrumbs
		]
	};
}

// A literal '<' could end the script element even inside a JSON string.
export function jsonLdScript(schema: NonNullable<ReturnType<typeof pageSchema>>): string {
	const json = JSON.stringify(schema).replace(/</g, '\\u003c');
	return `<script type="application/ld+json">${json}</script>`;
}
