<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Page that is only a title and running text: Über, Impressum, Datenschutz, Partnerhinweise */
	let { title, children }: { title: string; children: Snippet } = $props();
</script>

<div class="wrap axis-page">
	<article class="axis-row text-page">
		<h1 class="axis-body axis-title">{title}</h1>
		<div class="axis-body prose">{@render children()}</div>
	</article>
</div>

<style>
	.text-page {
		row-gap: var(--space-8);
	}

	.axis-title,
	.prose {
		max-width: var(--prose-max);
	}

	.prose > :global(h2) {
		margin-top: var(--space-12);
	}

	.prose :global(address) {
		font-style: normal;
	}

	@media (max-width: 720px) {
		.text-page {
			row-gap: var(--space-6);
		}

		.prose > :global(h2) {
			margin-top: var(--space-10);
		}
	}
</style>
