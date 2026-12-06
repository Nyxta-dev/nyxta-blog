<script lang="ts">
	import '@fontsource/archivo/400.css';
	import '@fontsource/archivo/500.css';
	import '@fontsource/archivo/600.css';
	import '@fontsource/source-serif-4/400.css';
	import '@fontsource/source-serif-4/500.css';
	import '@fontsource/source-serif-4/600.css';
	import '@fontsource/ibm-plex-mono/400.css';
	import '@fontsource/ibm-plex-mono/500.css';
	import '../app.css';
	import { page } from '$app/state';
	import Masthead from '$lib/components/Masthead.svelte';
	import Footer from '$lib/components/Footer.svelte';

	let { data, children } = $props();

	const isCms = $derived(page.url.pathname.startsWith('/cms'));
</script>

{#if isCms}
	{@render children()}
{:else}
	<div class="site-shell">
		<Masthead session={data.session} />
		<main class="site-main">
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
</style>
