<script lang="ts">
	import type { TimeSeriesPoint } from '#lib/analyticsTypes';

	let {
		series,
		unit,
		timezone = 'Europe/Berlin'
	}: {
		series: TimeSeriesPoint[];
		unit: 'hour' | 'day' | 'month';
		timezone?: string;
	} = $props();

	let activeIndex = $state<number | null>(null);
	let showSessions = $state(true);
	let containerWidth = $state(0);

	const VIEW_W = $derived(Math.max(320, Math.round(containerWidth || 920)));
	const VIEW_H = $derived(VIEW_W < 560 ? 210 : 252);
	const PAD_L = 44;
	const PAD_R = 14;
	const PAD_T = 16;
	const PAD_B = 32;
	const PLOT_W = $derived(VIEW_W - PAD_L - PAD_R);
	const PLOT_H = $derived(VIEW_H - PAD_T - PAD_B);

	const numberFmt = new Intl.NumberFormat('de-DE');

	function formatAxisLabel(iso: string, mode: 'hour' | 'day' | 'month'): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		try {
			if (mode === 'hour') {
				return new Intl.DateTimeFormat('de-DE', {
					hour: '2-digit',
					minute: '2-digit',
					timeZone: timezone
				}).format(d);
			}
			if (mode === 'month') {
				return new Intl.DateTimeFormat('de-DE', {
					month: 'short',
					year: '2-digit',
					timeZone: timezone
				}).format(d);
			}
			return new Intl.DateTimeFormat('de-DE', {
				day: '2-digit',
				month: '2-digit',
				timeZone: timezone
			}).format(d);
		} catch {
			return iso.slice(0, 10);
		}
	}

	function formatFullLabel(iso: string, mode: 'hour' | 'day' | 'month'): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		try {
			if (mode === 'hour') {
				return new Intl.DateTimeFormat('de-DE', {
					day: '2-digit',
					month: '2-digit',
					hour: '2-digit',
					minute: '2-digit',
					timeZone: timezone
				}).format(d);
			}
			if (mode === 'month') {
				return new Intl.DateTimeFormat('de-DE', {
					month: 'long',
					year: 'numeric',
					timeZone: timezone
				}).format(d);
			}
			return new Intl.DateTimeFormat('de-DE', {
				weekday: 'short',
				day: '2-digit',
				month: '2-digit',
				year: 'numeric',
				timeZone: timezone
			}).format(d);
		} catch {
			return iso.slice(0, 10);
		}
	}

	function niceCeiling(rawMax: number): number {
		if (rawMax <= 4) return 4;
		const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
		const scaled = rawMax / magnitude;
		const step = scaled <= 1.2 ? 1.2 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10;
		return Math.ceil(step * magnitude);
	}

	const maxValue = $derived.by(() => {
		let max = 0;
		for (const pt of series) {
			if (pt.pageviews > max) max = pt.pageviews;
			if (showSessions && pt.sessions > max) max = pt.sessions;
		}
		return niceCeiling(max);
	});

	const yTicks = $derived([0, 0.25, 0.5, 0.75, 1].map((frac) => Math.round(maxValue * frac)));

	const geometry = $derived.by(() => {
		const n = series.length;
		const plotW = PLOT_W;
		const plotH = PLOT_H;
		if (n === 0) return { bars: [], sessionPath: '', xTickIndices: [] as number[] };

		const slotW = plotW / n;
		const barW = Math.max(3, Math.min(28, slotW * (n > 45 ? 0.72 : 0.62)));

		const bars = series.map((pt, i) => {
			const cx = PAD_L + slotW * i + slotW / 2;
			const pvH = maxValue > 0 ? (pt.pageviews / maxValue) * plotH : 0;
			const sessH = maxValue > 0 ? (pt.sessions / maxValue) * plotH : 0;
			return {
				index: i,
				cx,
				x: cx - barW / 2,
				w: barW,
				slotX: PAD_L + slotW * i,
				slotW,
				pvY: PAD_T + plotH - pvH,
				pvH,
				sessY: PAD_T + plotH - sessH,
				point: pt
			};
		});

		const sessionPath = bars
			.map((b, i) => `${i === 0 ? 'M' : 'L'}${b.cx.toFixed(1)},${b.sessY.toFixed(1)}`)
			.join(' ');

		const maxTicks = VIEW_W < 520 ? 4 : 7;
		const targetTicks = Math.min(n, maxTicks);
		const xTickIndices: number[] = [];
		if (n <= maxTicks) {
			for (let i = 0; i < n; i++) xTickIndices.push(i);
		} else {
			for (let t = 0; t < targetTicks; t++) {
				const idx = Math.round((t * (n - 1)) / (targetTicks - 1));
				if (!xTickIndices.includes(idx)) xTickIndices.push(idx);
			}
		}

		return { bars, sessionPath, xTickIndices };
	});

	const activePoint = $derived(
		activeIndex !== null && series[activeIndex] ? series[activeIndex] : null
	);

	const peakPoint = $derived.by(() => {
		if (series.length === 0) return null;
		let best = series[0];
		for (const pt of series) {
			if (pt.pageviews > best.pageviews) best = pt;
		}
		return best;
	});

	function formatCompactTick(val: number): string {
		if (val >= 10000) return `${Math.round(val / 1000)}k`;
		if (val >= 1000) return `${(val / 1000).toFixed(1).replace('.', ',')}k`;
		return String(val);
	}

	function handleChartKeydown(e: KeyboardEvent) {
		if (series.length === 0) return;
		if (e.key === 'ArrowRight') {
			e.preventDefault();
			activeIndex = activeIndex === null ? 0 : Math.min(series.length - 1, activeIndex + 1);
		} else if (e.key === 'ArrowLeft') {
			e.preventDefault();
			activeIndex =
				activeIndex === null ? series.length - 1 : Math.max(0, activeIndex - 1);
		} else if (e.key === 'Escape') {
			activeIndex = null;
		}
	}
</script>

<section class="chart-panel" aria-label="Zeitverlauf der Seitenaufrufe">
	<div class="chart-head">
		<div class="chart-title-group">
			<h2>Zeitverlauf</h2>
			{#if activePoint}
				<p class="chart-readout tabular" aria-live="polite">
					<span class="readout-date">{formatFullLabel(activePoint.timestamp, unit)}</span>
					<span class="readout-sep" aria-hidden="true">·</span>
					<span class="readout-pv">
						<strong>{numberFmt.format(activePoint.pageviews)}</strong> Aufrufe
					</span>
					{#if showSessions}
						<span class="readout-sep" aria-hidden="true">·</span>
						<span class="readout-sess">
							<strong>{numberFmt.format(activePoint.sessions)}</strong> Sitzungen
						</span>
					{/if}
				</p>
			{:else if peakPoint && peakPoint.pageviews > 0}
				<p class="chart-readout tabular">
					Spitze: <strong>{numberFmt.format(peakPoint.pageviews)}</strong> Aufrufe am
					{formatFullLabel(peakPoint.timestamp, unit)}
				</p>
			{:else}
				<p class="chart-readout">Keine Messwerte im gewählten Zeitraum</p>
			{/if}
		</div>

		<div class="chart-legend">
			<span class="legend-item">
				<span class="legend-swatch legend-swatch--pv" aria-hidden="true"></span>
				Aufrufe
			</span>
			<button
				type="button"
				class="legend-toggle"
				class:legend-toggle--off={!showSessions}
				aria-pressed={showSessions}
				onclick={() => (showSessions = !showSessions)}
			>
				<span class="legend-swatch legend-swatch--sess" aria-hidden="true"></span>
				Sitzungen
			</button>
		</div>
	</div>

	{#if series.length === 0}
		<div class="chart-empty">
			<p>Für diesen Zeitraum liegen noch keine Zeitreihendaten vor.</p>
		</div>
	{:else}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div
			class="chart-canvas"
			bind:clientWidth={containerWidth}
			role="region"
			aria-label="Diagramm der Seitenaufrufe und Sitzungen (Pfeiltasten links/rechts zur Auswahl)"
			tabindex="0"
			onpointerleave={() => (activeIndex = null)}
			onblur={() => (activeIndex = null)}
			onkeydown={handleChartKeydown}
		>
			<svg viewBox="0 0 {VIEW_W} {VIEW_H}" width="100%" height={VIEW_H} class="chart-svg">
				<!-- Horizontal gridlines -->
				{#each yTicks as tick (tick)}
					{@const y = PAD_T + PLOT_H - (maxValue > 0 ? (tick / maxValue) * PLOT_H : 0)}
					<line
						x1={PAD_L}
						x2={VIEW_W - PAD_R}
						y1={y}
						y2={y}
						class="grid-line"
						class:grid-line--base={tick === 0}
					/>
					<text x={PAD_L - 8} y={y + 4} text-anchor="end" class="axis-text tabular">
						{formatCompactTick(tick)}
					</text>
				{/each}

				<!-- Hover vertical band -->
				{#if activeIndex !== null && geometry.bars[activeIndex]}
					{@const activeBar = geometry.bars[activeIndex]}
					<rect
						x={activeBar.slotX}
						y={PAD_T}
						width={activeBar.slotW}
						height={PLOT_H}
						class="hover-band"
					/>
				{/if}

				<!-- Pageviews bars -->
				{#each geometry.bars as bar (bar.index)}
					<rect
						x={bar.x}
						y={bar.pvY}
						width={bar.w}
						height={Math.max(bar.point.pageviews > 0 ? 2 : 0, bar.pvH)}
						rx="1.5"
						class="pv-bar"
						class:pv-bar--active={activeIndex === bar.index}
					/>
				{/each}

				<!-- Sessions line -->
				{#if showSessions && geometry.sessionPath}
					<path d={geometry.sessionPath} fill="none" class="sess-line" />
					{#if activeIndex !== null && geometry.bars[activeIndex]}
						{@const activeBar = geometry.bars[activeIndex]}
						<circle cx={activeBar.cx} cy={activeBar.sessY} r="3.5" class="sess-dot" />
					{/if}
				{/if}

				<!-- X-axis labels -->
				{#each geometry.xTickIndices as idx (idx)}
					{@const bar = geometry.bars[idx]}
					{#if bar}
						<text x={bar.cx} y={VIEW_H - 10} text-anchor="middle" class="axis-text tabular">
							{formatAxisLabel(bar.point.timestamp, unit)}
						</text>
					{/if}
				{/each}

				<!-- Pointer hit columns -->
				{#each geometry.bars as bar (bar.index)}
					<rect
						x={bar.slotX}
						y={PAD_T}
						width={bar.slotW}
						height={PLOT_H}
						fill="transparent"
						class="hit-slot"
						role="presentation"
						onpointerenter={() => (activeIndex = bar.index)}
					/>
				{/each}
			</svg>
		</div>
	{/if}
</section>

<style>
	.chart-panel {
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		padding: var(--space-5) var(--space-6);
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.chart-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-4);
		flex-wrap: wrap;
	}

	.chart-title-group {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		min-width: 0;
	}

	.chart-title-group h2 {
		font-size: 14px;
		font-weight: 600;
		color: var(--ink-primary);
		line-height: 1.3;
	}

	.chart-readout {
		font-size: 13px;
		color: var(--ink-muted);
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		min-height: 20px;
	}

	.chart-readout strong {
		color: var(--ink-primary);
		font-weight: 600;
	}

	.readout-date {
		color: var(--ink-secondary);
		font-weight: 500;
	}

	.readout-sep {
		color: var(--line-control);
	}

	.chart-legend {
		display: inline-flex;
		align-items: center;
		gap: var(--space-3);
	}

	.legend-item,
	.legend-toggle {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		padding: 4px 8px;
		border-radius: var(--radius-xs);
	}

	.legend-toggle {
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		cursor: pointer;
		transition:
			opacity 140ms var(--ease),
			border-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.legend-toggle:hover {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.legend-toggle--off {
		opacity: 0.45;
	}

	.legend-swatch {
		display: inline-block;
		flex: none;
	}

	.legend-swatch--pv {
		width: 10px;
		height: 10px;
		border-radius: 1.5px;
		background-color: var(--accent);
	}

	.legend-swatch--sess {
		width: 14px;
		height: 2px;
		background-color: var(--ink-primary);
	}

	.chart-canvas {
		width: 100%;
		overflow: hidden;
		border-radius: var(--radius-xs);
	}

	.chart-svg {
		display: block;
		width: 100%;
		overflow: visible;
	}

	.grid-line {
		stroke: var(--line-hairline);
		stroke-width: 1;
	}

	.grid-line--base {
		stroke: var(--line-control);
		stroke-opacity: 0.45;
	}

	.axis-text {
		fill: var(--ink-muted);
		font-family: var(--font-display);
		font-size: 11px;
		font-variant-numeric: tabular-nums;
	}

	.hover-band {
		fill: var(--accent-soft);
		opacity: 0.65;
	}

	.pv-bar {
		fill: var(--accent);
		opacity: 0.82;
		transition: opacity 100ms var(--ease);
	}

	.pv-bar--active {
		opacity: 1;
	}

	.sess-line {
		stroke: var(--ink-primary);
		stroke-width: 1.75;
		stroke-linejoin: round;
		stroke-linecap: round;
	}

	.sess-dot {
		fill: var(--bg-page);
		stroke: var(--ink-primary);
		stroke-width: 2;
	}

	.hit-slot {
		cursor: crosshair;
	}

	.chart-empty {
		padding: var(--space-10) var(--space-4);
		text-align: center;
		color: var(--ink-muted);
		font-size: 13px;
		border-top: 1px solid var(--line-hairline);
	}

	@media (max-width: 640px) {
		.chart-panel {
			padding: var(--space-4);
		}
	}
</style>
