<script lang="ts">
	import { page } from '$app/state';
	import type { SectionConfig } from '#lib/contentModel';
	import { jsonLdScript, pageSchema, type ArticleByline } from '#lib/structuredData';

	let {
		title,
		ogTitle,
		description,
		path,
		type = 'website',
		image,
		imageAlt,
		socialImagePath,
		section,
		byline,
		siteUrl
	}: {
		title: string;
		ogTitle?: string;
		description: string;
		path?: string;
		type?: 'website' | 'article';
		image?: string | null;
		imageAlt?: string;
		socialImagePath?: string;
		section?: SectionConfig;
		byline?: ArticleByline;
		siteUrl?: string;
	} = $props();

	const baseUrl = $derived(
		(siteUrl || (page.data as { site?: { url?: string } })?.site?.url || 'https://nyxta.dev').replace(
			/\/+$/,
			''
		)
	);

	const canonicalUrl = $derived.by(() => {
		const rawPath = path ?? page.url.pathname;
		const normalized = rawPath === '/' ? '/' : rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
		return normalized === '/' ? `${baseUrl}/` : `${baseUrl}${normalized}`;
	});

	const resolvedImage = $derived.by(() => {
		const raw = (image || '').trim();
		if (!raw) return `${baseUrl}/og-default.png`;
		if (/^https?:\/\//i.test(raw)) return raw;
		return `${baseUrl}${raw.startsWith('/') ? raw : `/${raw}`}`;
	});

	const socialImage = $derived(socialImagePath ? baseUrl + socialImagePath : resolvedImage);
	const socialTitle = $derived(ogTitle || title);
	const resolvedImageAlt = $derived(imageAlt || socialTitle);
	const schema = $derived(pageSchema({
		baseUrl,
		canonicalUrl,
		title: socialTitle,
		description,
		image: image?.trim() ? resolvedImage : undefined,
		section,
		byline
	}));
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<link rel="canonical" href={canonicalUrl} />
	<meta property="og:site_name" content="nyxta.dev" />
	<meta property="og:locale" content="de_DE" />
	<meta property="og:type" content={type} />
	<meta property="og:url" content={canonicalUrl} />
	<meta property="og:title" content={socialTitle} />
	<meta property="og:description" content={description} />
	<meta property="og:image" content={socialImage} />
	{#if socialImagePath || !image}
		<meta property="og:image:type" content="image/png" />
	{/if}
	<meta property="og:image:alt" content={resolvedImageAlt} />
	{#if !image}
		<meta property="og:image:width" content="1200" />
		<meta property="og:image:height" content="630" />
	{/if}
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={socialTitle} />
	<meta name="twitter:description" content={description} />
	<meta name="twitter:image" content={socialImage} />
	<meta name="twitter:image:alt" content={resolvedImageAlt} />
	{#if schema}
		{@html jsonLdScript(schema)}
	{/if}
</svelte:head>
