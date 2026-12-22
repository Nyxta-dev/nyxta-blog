<script lang="ts">
	import { onMount } from 'svelte';

	export interface SpellingMenuItem {
		label: string;
		run: () => void;
	}

	let {
		pos,
		suggestions,
		actions,
		explanation = '',
		onClose
	}: {
		pos: { top: number; left: number };
		suggestions: SpellingMenuItem[];
		actions: SpellingMenuItem[];
		explanation?: string;
		onClose: (refocus: boolean) => void;
	} = $props();

	let menuEl: HTMLDivElement;

	const buttons = () => [...menuEl.querySelectorAll('button')];

	onMount(() => {
		buttons()[0]?.focus({ preventScroll: true });
		menuEl.scrollIntoView({ block: 'nearest' });
	});

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' || event.key === 'Tab') {
			event.preventDefault();
			event.stopPropagation();
			onClose(true);
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const all = buttons();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			const current = all.indexOf(document.activeElement as HTMLButtonElement);
			all[(current + step + all.length) % all.length].focus();
		}
	}
</script>

{#snippet entry(item: SpellingMenuItem, strong: boolean)}
	<button
		type="button"
		role="menuitem"
		tabindex="-1"
		class="entry"
		class:entry--strong={strong}
		onmouseenter={(e) => e.currentTarget.focus()}
		onclick={item.run}
	>
		{item.label}
	</button>
{/snippet}

<svelte:window onpointerdown={(e) => !menuEl.contains(e.target as Node) && onClose(false)} />

<div
	bind:this={menuEl}
	class="spelling-menu"
	role="menu"
	tabindex="-1"
	aria-label="Korrekturvorschläge"
	style="top: {pos.top}px; left: {pos.left}px;"
	onkeydown={onKeydown}
>
	{#if explanation}
		<p class="note">{explanation}</p>
	{/if}
	{#each suggestions as item (item.label)}
		{@render entry(item, true)}
	{:else}
		<p class="note">Keine Vorschläge</p>
	{/each}
	<div class="sep" role="separator"></div>
	{#each actions as item (item.label)}
		{@render entry(item, false)}
	{/each}
</div>

<style>
	.spelling-menu {
		position: absolute;
		z-index: 35;
		width: max-content;
		min-width: 200px;
		max-width: min(300px, calc(100vw - 32px));
		padding: 4px;
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		box-shadow: var(--shadow-popover);
	}

	.entry {
		display: block;
		width: 100%;
		padding: 7px 8px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		font-size: 13px;
		color: var(--ink-primary);
		text-align: left;
		overflow-wrap: anywhere;
		cursor: pointer;
	}

	.entry--strong {
		font-weight: 600;
	}

	.entry:focus {
		outline: none;
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.note {
		margin: 0;
		padding: 7px 8px;
		font-size: 12px;
		line-height: 1.45;
		color: var(--ink-secondary);
	}

	.sep {
		height: 1px;
		margin: 4px 0;
		background-color: var(--line-hairline);
	}
</style>
