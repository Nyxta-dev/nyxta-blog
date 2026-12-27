<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, text, children }: { title: string; text: string; children: Snippet } = $props();
</script>

<div class="axis-row empty">
	<div class="axis-body">
		<h2>{title}</h2>
		<p>{text}</p>
		<div class="empty-actions">{@render children()}</div>
	</div>
</div>

<style>
	.empty {
		padding: var(--space-8) 0;
		border-top: 1px solid var(--line-hairline);
	}

	h2 {
		font-size: var(--text-xl);
		font-weight: 600;
		line-height: 1.3;
		letter-spacing: -0.015em;
	}

	p {
		max-width: 60ch;
		margin-top: var(--space-2);
		font-size: var(--text-md);
		line-height: 1.6;
		color: var(--ink-secondary);
		overflow-wrap: anywhere;
	}

	.empty-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		margin-top: var(--space-5);
	}
</style>
