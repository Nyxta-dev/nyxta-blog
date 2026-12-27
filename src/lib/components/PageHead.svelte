<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		deck,
		hidden = false,
		children
	}: {
		title: string;
		deck: string;
		/** Section that only editors can open */
		hidden?: boolean;
		children?: Snippet;
	} = $props();
</script>

{#if hidden}
	<p class="hidden-note" role="status">
		<strong>Redaktionsvorschau:</strong> Der Bereich „{title}“ ist aktuell für Besucher ausgeblendet und
		kann im <a href="/cms">CMS unter Bereiche</a> aktiviert werden.
	</p>
{/if}

<header class="axis-split page-head">
	<div class="axis-row">
		<h1 class="axis-body axis-title">{title}</h1>
	</div>
	<div class="axis-aside">
		<p class="axis-deck">{deck}</p>
		{@render children?.()}
	</div>
</header>

<style>
	.page-head {
		padding-bottom: var(--space-8);
		border-bottom: 1px solid var(--line-strong);
	}

	.hidden-note {
		margin-bottom: var(--space-8);
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--line-control);
		border-left: 3px solid var(--accent);
		border-radius: var(--radius-xs);
		background-color: var(--accent-soft);
		font-size: var(--text-sm);
		color: var(--ink-primary);
	}

	.hidden-note a {
		color: var(--accent);
		text-decoration: underline;
	}
</style>
