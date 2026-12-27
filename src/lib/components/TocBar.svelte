<script lang="ts">
	import type { ArticleHeading } from '#lib/server/markdown';

	let { headings, activeId }: { headings: ArticleHeading[]; activeId: string } = $props();

	let bar = $state<HTMLDetailsElement>();
	let open = $state(false);
	let sticky = $state(false);
	const current = $derived(headings.find((h) => h.id === activeId)?.text);

	// Without JavaScript nothing closes the list after a jump, so the bar only sticks once it can.
	$effect(() => {
		sticky = true;
	});

	const isOutside = (target: EventTarget | null) => target instanceof Node && !bar?.contains(target);

	/**
	 * Safari does not focus a tapped link but the nearest focusable element around it, here <main>.
	 * Closing the list then would swallow the tap, so focus on a parent of the bar does not count.
	 */
	function closeOnFocus(e: FocusEvent) {
		if (isOutside(e.target) && !(e.target as Node).contains(bar ?? null)) open = false;
	}

	function closeOnEscape(e: KeyboardEvent) {
		if (e.key !== 'Escape' || !open) return;
		open = false;
		bar?.querySelector('summary')?.focus();
	}
</script>

<svelte:window
	onkeydown={closeOnEscape}
	onpointerdown={(e) => isOutside(e.target) && (open = false)}
	onfocusin={closeOnFocus}
/>

<details bind:this={bar} bind:open class="toc-mobile" class:toc-mobile--sticky={sticky}>
	<summary class="chevron">
		<span class="toc-label">Inhalt</span>
		<span class="toc-current">{current ?? `${headings.length} Abschnitte`}</span>
	</summary>
	<ol class="plain-list">
		{#each headings as h (h.id)}
			<li class:toc-sub={h.depth === 3}>
				<a
					href="#{h.id}"
					aria-current={activeId === h.id ? 'location' : undefined}
					onclick={() => (open = false)}>{h.text}</a
				>
			</li>
		{/each}
	</ol>
</details>

<style>
	.toc-mobile {
		display: none;
	}

	@media (max-width: 1080px) {
		.toc-mobile {
			display: block;
			margin: var(--space-8) calc(-1 * var(--wrap-pad)) 0;
			border-block: 1px solid var(--line-hairline);
			background-color: var(--bg-page);
		}
	}

	/* Above the letter bar, below the reading progress (40) and the glossary card (35) */
	.toc-mobile--sticky {
		position: sticky;
		top: 0;
		z-index: 30;
	}

	summary {
		display: flex;
		align-items: center;
		min-height: 48px;
		padding: 0 var(--wrap-pad);
		font-size: var(--text-sm);
		list-style: none;
		cursor: pointer;
	}

	summary::-webkit-details-marker {
		display: none;
	}

	summary:focus-visible {
		outline-offset: -2px;
	}

	.toc-mobile[open] summary::after {
		transform: translateY(2px) rotate(225deg);
	}

	.toc-label {
		flex: none;
		width: var(--axis);
		font-weight: 600;
	}

	.toc-current {
		flex: 1 1 auto;
		min-width: 0;
		margin-right: var(--space-3);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--ink-secondary);
	}

	ol {
		max-height: min(60vh, 420px);
		padding: 0 var(--wrap-pad) var(--space-4) calc(var(--wrap-pad) + var(--axis));
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	/* An overlay, so opening the list does not move the text the reader is at */
	.toc-mobile--sticky ol {
		position: absolute;
		inset: 100% 0 auto;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		box-shadow: var(--shadow-popover);
	}

	a {
		position: relative;
		display: flex;
		align-items: center;
		min-height: 44px;
		padding: var(--space-1) 0;
		font-size: var(--text-md);
		line-height: 1.4;
		color: var(--ink-secondary);
	}

	a:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	a:focus-visible {
		outline-offset: -2px;
	}

	a[aria-current] {
		color: var(--accent);
	}

	a[aria-current]::before {
		content: '';
		position: absolute;
		inset: var(--space-2) auto var(--space-2) -14px;
		width: 2px;
		background-color: var(--accent);
	}

	.toc-sub {
		padding-left: var(--space-4);
	}

	@media (max-width: 720px) {
		.toc-label {
			width: auto;
			margin-right: var(--space-3);
		}

		ol {
			padding-left: var(--wrap-pad);
		}
	}
</style>
