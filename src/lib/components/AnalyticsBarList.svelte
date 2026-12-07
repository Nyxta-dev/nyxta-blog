<script lang="ts">
	export interface BarListItem {
		label: string;
		value: number;
		sharePct: number;
		sublabel?: string;
		mono?: boolean;
	}

	let {
		items,
		emptyText = 'Keine Daten im gewählten Zeitraum.',
		valueLabel = 'Aufrufe'
	}: {
		items: BarListItem[];
		emptyText?: string;
		valueLabel?: string;
	} = $props();

	const numberFmt = new Intl.NumberFormat('de-DE');
	const maxVal = $derived(items.reduce((acc, item) => (item.value > acc ? item.value : acc), 0));
</script>

{#if items.length === 0}
	<p class="bar-empty">{emptyText}</p>
{:else}
	<ul class="bar-list" aria-label={valueLabel}>
		{#each items as item, idx (item.label + '-' + idx)}
			{@const barWidth = maxVal > 0 ? Math.max(2, (item.value / maxVal) * 100) : 0}
			<li class="bar-row">
				<div class="bar-track" aria-hidden="true">
					<div
						class="bar-fill"
						class:bar-fill--lead={idx === 0}
						style="width: {barWidth.toFixed(1)}%"
					></div>
				</div>
				<div class="bar-content">
					<div class="bar-label-wrap">
						<span class="bar-label" class:bar-label--mono={item.mono} title={item.label}>
							{item.label}
						</span>
						{#if item.sublabel}
							<span class="bar-sublabel">{item.sublabel}</span>
						{/if}
					</div>
					<div class="bar-metrics tabular">
						<span class="bar-value">{numberFmt.format(item.value)}</span>
						<span class="bar-share">{item.sharePct.toFixed(1).replace('.', ',')} %</span>
					</div>
				</div>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.bar-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.bar-row {
		position: relative;
		border-radius: var(--radius-xs);
		overflow: hidden;
		min-height: 32px;
		display: flex;
		align-items: center;
	}

	.bar-track {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.bar-fill {
		height: 100%;
		background-color: var(--bg-subtle);
		border-radius: var(--radius-xs);
		transition: width 220ms var(--ease);
	}

	.bar-fill--lead {
		background-color: var(--accent-soft);
	}

	.bar-content {
		position: relative;
		z-index: 1;
		width: 100%;
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		padding: 6px 10px;
	}

	.bar-label-wrap {
		display: flex;
		align-items: baseline;
		gap: 8px;
		min-width: 0;
	}

	.bar-label {
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bar-label--mono {
		font-family: var(--font-mono);
		font-size: 12px;
	}

	.bar-sublabel {
		font-size: 11.5px;
		color: var(--ink-muted);
		white-space: nowrap;
	}

	.bar-metrics {
		display: inline-flex;
		align-items: baseline;
		gap: 10px;
		flex: none;
	}

	.bar-value {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.bar-share {
		font-size: 11.5px;
		color: var(--ink-muted);
		min-width: 46px;
		text-align: right;
	}

	.bar-empty {
		font-size: 13px;
		color: var(--ink-muted);
		padding: var(--space-4) 0;
	}
</style>
