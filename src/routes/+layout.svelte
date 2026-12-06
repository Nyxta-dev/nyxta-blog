<script lang="ts">
	import '@fontsource/montserrat/latin-400.css';
	import '@fontsource/montserrat/latin-ext-400.css';
	import '@fontsource/montserrat/latin-400-italic.css';
	import '@fontsource/montserrat/latin-ext-400-italic.css';
	import '@fontsource/montserrat/latin-500.css';
	import '@fontsource/montserrat/latin-ext-500.css';
	import '@fontsource/montserrat/latin-600.css';
	import '@fontsource/montserrat/latin-ext-600.css';
	import '@fontsource/montserrat/latin-700.css';
	import '@fontsource/montserrat/latin-ext-700.css';
	import '@fontsource/ibm-plex-mono/latin-400.css';
	import '@fontsource/ibm-plex-mono/latin-ext-400.css';
	import '@fontsource/ibm-plex-mono/latin-500.css';
	import '@fontsource/ibm-plex-mono/latin-ext-500.css';
	import '../app.css';
	import { page } from '$app/state';
	import Masthead from '#lib/components/Masthead.svelte';
	import Footer from '#lib/components/Footer.svelte';

	let { data, children } = $props();

	const isCms = $derived(page.url.pathname.startsWith('/cms'));
</script>

{#if isCms}
	{@render children()}
{:else}
	<div class="site-shell">
		<a href="#main-content" class="skip-link">Zum Inhalt springen</a>
		<Masthead session={data.session} />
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
