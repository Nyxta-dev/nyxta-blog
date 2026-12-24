<script lang="ts">
	import { statusLabel } from '#lib/contentModel';
	import type { ExistingGlossaryEntry } from '#lib/glossaryDrafts';

	let { entry }: { entry: ExistingGlossaryEntry } = $props();
</script>

<div class="existing">
	<p>
		„{entry.term}“ gibt es schon im Glossar:
		<a href="/cms?id={entry.id}" target="_blank" rel="noopener">
			{entry.title}<span class="sr-only"> (öffnet in neuem Tab)</span></a
		>
		({statusLabel(entry.status)})
	</p>
	{#if entry.short}<p class="short">{entry.short}</p>{/if}
</div>

<style>
	.existing {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 8px 10px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		font-size: 13px;
		line-height: 1.5;
		color: var(--ink-primary);
	}

	a {
		color: var(--accent);
		text-decoration: underline;
	}

	.short {
		color: var(--ink-secondary);
	}
</style>
