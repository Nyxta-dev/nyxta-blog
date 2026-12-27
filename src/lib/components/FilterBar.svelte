<script lang="ts">
	import { page } from '$app/state';
	import type { CountLabel } from '#lib/entries';
	import { activeFilters, splitFilters, withoutFilter, type FilterField } from '#lib/filters';

	let {
		action,
		label,
		query,
		queryLabel = 'Stichwort',
		placeholder,
		fields,
		primary = ['topic'],
		submit = 'Filtern',
		active,
		count
	}: {
		action: string;
		label: string;
		query: string;
		queryLabel?: string;
		placeholder: string;
		fields: FilterField[];
		/** Fields that stay visible, all others move behind "Weitere Filter". */
		primary?: readonly string[];
		submit?: string;
		active: boolean;
		count: CountLabel;
	} = $props();

	const groups = $derived(splitFilters(fields, primary));
	const chips = $derived(activeFilters(query, fields));
</script>

{#snippet control(field: FilterField)}
	<div class="field">
		<label for="f-{field.name}">{field.label}</label>
		{#if field.placeholder}
			<input
				id="f-{field.name}"
				type="text"
				name={field.name}
				value={field.value}
				list="f-{field.name}-list"
				placeholder={field.placeholder}
			/>
			<datalist id="f-{field.name}-list">
				{#each field.options as option (option.value)}
					<option value={option.value}>{option.label} ({option.count})</option>
				{/each}
			</datalist>
		{:else}
			<span class="select chevron">
				<select id="f-{field.name}" name={field.name}>
					<option value="">{field.all}</option>
					{#each field.options as option (option.value)}
						<option
							value={option.value}
							selected={field.value.toLowerCase() === option.value.toLowerCase()}
						>
							{option.label} ({option.count})
						</option>
					{/each}
				</select>
			</span>
		{/if}
	</div>
{/snippet}

<form class="filter-bar axis-row" method="GET" {action} role="search" aria-label={label}>
	<p class="axis-gutter" role="status">
		<span class="sr-only">{count.text}</span>
		<span class="axis-value" aria-hidden="true">{count.value}</span>
		<span class="axis-note" aria-hidden="true">{count.noun}</span>
	</p>

	<div class="axis-body filter-body">
		<div class="filter-main">
			<div class="field field--query">
				<label for="f-q">{queryLabel}</label>
				<input id="f-q" type="search" name="q" value={query} {placeholder} />
			</div>

			{#each groups.main as field (field.name)}
				{@render control(field)}
			{/each}

			<div class="filter-actions">
				<button type="submit" class="btn btn--primary">{submit}</button>
				{#if active}
					<a href={action} class="btn btn--secondary">Zurücksetzen</a>
				{/if}
			</div>
		</div>

		{#if groups.more.length > 0}
			<details class="filter-more" open={groups.open}>
				<summary class="chevron">
					Weitere Filter: {groups.more.map((f) => f.label).join(', ')}
				</summary>
				<div class="filter-extra">
					{#each groups.more as field (field.name)}
						{@render control(field)}
					{/each}
				</div>
			</details>
		{/if}

		{#if chips.length > 0}
			<ul class="chip-row" aria-label="Aktive Filter">
				{#each chips as chip (chip.name)}
					<li>
						<a href={withoutFilter(page.url, chip.name)} class="label-chip label-chip--accent">
							{chip.text}
							<span class="sr-only">entfernen</span>
							<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
								<path d="M1 1l6 6M7 1L1 7" stroke="currentColor" stroke-width="1.5" />
							</svg>
						</a>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</form>

<style>
	.filter-bar {
		padding: var(--space-6) 0;
	}

	.filter-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.filter-main,
	.filter-extra {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-3);
	}

	.filter-extra {
		padding-top: var(--space-2);
	}

	.field {
		flex: 0 1 220px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.field--query {
		flex: 1 1 280px;
	}

	.field label {
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--ink-muted);
	}

	.field input,
	.field select {
		width: 100%;
		height: 36px;
		padding: 0 var(--space-3);
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: var(--text-sm);
		color: var(--ink-primary);
	}

	.field input::placeholder {
		color: var(--ink-muted);
		opacity: 1;
	}

	.select {
		position: relative;
		display: block;
		color: var(--ink-muted);
	}

	.select select {
		padding-right: var(--space-8);
		appearance: none;
		text-overflow: ellipsis;
	}

	.select::after {
		position: absolute;
		top: calc(50% - 3px);
		right: 14px;
		pointer-events: none;
	}

	.filter-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.filter-more summary {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 24px;
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--ink-secondary);
		list-style: none;
		cursor: pointer;
	}

	.filter-more summary::-webkit-details-marker {
		display: none;
	}

	.filter-more summary:hover {
		color: var(--accent);
	}

	.filter-more[open] summary::after {
		transform: translateY(2px) rotate(225deg);
	}

	/* iOS zooms into fields with text below 16px. */
	@media (hover: none), (pointer: coarse) {
		.field input,
		.field select {
			height: 44px;
			font-size: 16px;
		}

		.filter-more summary {
			min-height: 44px;
		}
	}

	@media (max-width: 720px) {
		.filter-bar {
			row-gap: var(--space-3);
			padding: var(--space-5) 0;
		}

		.field {
			flex: 1 1 140px;
		}

		.field--query {
			flex-basis: 100%;
		}
	}

	@media print {
		.filter-bar {
			display: none;
		}
	}
</style>
