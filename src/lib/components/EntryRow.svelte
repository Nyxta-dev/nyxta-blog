<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { EntryChip, EntryFact, GutterLabel } from '#lib/entries';

	let {
		gutter,
		title,
		href,
		excerpt = '',
		facts = [],
		chips = [],
		level = 2,
		variant = 'default',
		action,
		children
	}: {
		gutter: GutterLabel;
		title: string;
		href: string;
		excerpt?: string;
		facts?: EntryFact[];
		chips?: EntryChip[];
		level?: 2 | 3;
		/** `wide` puts the facts into the right column of the page grid, `lead` sets the title larger. */
		variant?: 'default' | 'wide' | 'lead';
		/** Button next to the facts, e.g. a download */
		action?: Snippet;
		/** Figure below the text */
		children?: Snippet;
	} = $props();
</script>

<li class="entry axis-row entry--{variant}">
	<p class="axis-gutter">
		{#if gutter.note}<span class="axis-note">{gutter.note}</span>{/if}
		<span class="axis-value">{gutter.value}</span>
	</p>

	<div class="axis-body">
		<svelte:element this={`h${level}`} class="entry-title"><a {href}>{title}</a></svelte:element>
		{#if excerpt}
			<p class="entry-excerpt">{excerpt}</p>
		{/if}
	</div>

	{#if facts.length > 0 || chips.length > 0 || action}
		<div class="axis-body entry-meta">
			{#if facts.length > 0 || action}
				<div class="entry-side">
					{#if facts.length > 0}
						<ul class="facts">
							{#each facts as fact, i (i)}
								<li>
									{#if fact.href}
										<a
											href={fact.href}
											title={fact.title}
											target={fact.external ? '_blank' : undefined}
											rel={fact.external ? 'noopener noreferrer' : undefined}>{fact.text}</a
										>
									{:else if fact.datetime}
										<time datetime={fact.datetime}>{fact.text}</time>
									{:else}
										{fact.text}
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
					{@render action?.()}
				</div>
			{/if}
			{#if chips.length > 0}
				<ul class="chip-row">
					{#each chips as chip, i (i)}
						<li>
							<a href={chip.href} class="label-chip" class:label-chip--accent={chip.accent}>
								{chip.text}
							</a>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}

	{#if children}
		<div class="axis-body entry-figure">{@render children()}</div>
	{/if}
</li>

<style>
	.entry {
		position: relative;
		row-gap: var(--space-3);
		padding: var(--space-6) 0;
		border-top: 1px solid var(--line-hairline);
	}

	.entry-title {
		font-size: var(--text-xl);
		font-weight: 600;
		line-height: 1.3;
		letter-spacing: -0.015em;
		color: var(--ink-primary);
	}

	/* The whole row opens the entry, links inside the row stay on top of it. */
	.entry-title a::after {
		content: '';
		position: absolute;
		inset: 0;
	}

	.entry-title a:hover {
		color: var(--accent);
		text-decoration: underline;
		text-decoration-thickness: 1px;
		text-underline-offset: 4px;
	}

	.entry-excerpt {
		max-width: 68ch;
		margin-top: var(--space-2);
		font-size: var(--text-md);
		line-height: 1.6;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.entry-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-4);
	}

	.entry-side {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-3);
	}

	/* Text between the links lets the click through to the row. */
	.entry-side {
		pointer-events: none;
	}

	.entry-meta :global(a) {
		position: relative;
		z-index: 1;
		pointer-events: auto;
	}

	.entry--lead .entry-title {
		font-size: var(--text-3xl);
		line-height: 1.15;
		letter-spacing: -0.02em;
	}

	.entry--lead .entry-excerpt {
		margin-top: var(--space-3);
		font-size: var(--text-lg);
	}

	.entry-figure {
		margin-top: var(--space-3);
	}

	@media (min-width: 961px) {
		.entry--wide {
			grid-template-columns: var(--gutter) minmax(0, 1fr) calc(var(--aside-col) + var(--gutter-gap));
			grid-template-rows: auto 1fr;
		}

		.entry--wide .entry-meta {
			display: contents;
		}

		.entry--wide .entry-side {
			grid-column: 3;
			grid-row: 1 / span 2;
			padding-left: var(--space-16);
		}

		.entry--wide .chip-row {
			grid-column: 2;
			grid-row: 2;
		}

		/* One fact per line, only date and reading time at the end share one. */
		.entry--wide .facts li:nth-last-child(n + 3) {
			flex-basis: 100%;
		}
	}

	@media (max-width: 720px) {
		.entry {
			row-gap: var(--space-1);
			padding: var(--space-5) 0;
		}

		.entry-meta {
			margin-top: var(--space-2);
		}

		.entry-figure {
			margin-top: var(--space-4);
		}
	}
</style>
