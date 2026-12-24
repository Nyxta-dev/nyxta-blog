<script lang="ts">
	// Fontsource's per-weight styles include unicode-range, so only used subsets load.
	import '@fontsource/montserrat/400.css';
	import '@fontsource/montserrat/400-italic.css';
	import '@fontsource/montserrat/500.css';
	import '@fontsource/montserrat/600.css';
	import '@fontsource/montserrat/700.css';
	import '@fontsource/ibm-plex-mono/400.css';
	import '@fontsource/ibm-plex-mono/500.css';
	import textFont from '@fontsource/montserrat/files/montserrat-latin-400-normal.woff2?url';
	import headingFont from '@fontsource/montserrat/files/montserrat-latin-600-normal.woff2?url';
	import '../app.css';
	import { page } from '$app/state';
	import Masthead from '#lib/components/Masthead.svelte';
	import Footer from '#lib/components/Footer.svelte';

	let { data, children } = $props();

	const isCms = $derived(page.url.pathname.startsWith('/cms'));
	const showAnalytics = $derived(
		Boolean(data.analytics.enabled && data.analytics.websiteId && !isCms && !data.session)
	);
</script>

<svelte:head>
	{#if !isCms}
		<link rel="preload" href={textFont} as="font" type="font/woff2" crossorigin="anonymous" />
		<link rel="preload" href={headingFont} as="font" type="font/woff2" crossorigin="anonymous" />
	{/if}
	{#if showAnalytics}
		<script
			defer
			src={data.analytics.scriptSrc}
			data-website-id={data.analytics.websiteId}
			data-host-url={data.analytics.hostUrl}
			data-domains={data.analytics.domains ?? undefined}
			data-do-not-track="true"
			data-exclude-search="true"
			data-exclude-hash="true"
		></script>
	{/if}
</svelte:head>

{#if isCms}
	{@render children()}
{:else}
	<div class="site-shell">
		<a href="#main-content" class="skip-link">Zum Inhalt springen</a>
		<Masthead session={data.session} visibleSections={data.visibleSections} />
		<main id="main-content" class="site-main" tabindex="-1">
			{@render children()}
		</main>
		<Footer portalUrl={data.site.portalUrl} repoUrl={data.site.repoUrl} />
	</div>
{/if}

<style>
	.site-shell {
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
	}

	.site-main {
		flex: 1 0 auto;
	}

	.site-main:focus {
		outline: none;
	}
</style>
