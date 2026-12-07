<script lang="ts">
	import { untrack } from 'svelte';
	import { replaceState } from '$app/navigation';
	import NyxtaLogo from '#lib/components/NyxtaLogo.svelte';
	import AnalyticsChart from '#lib/components/AnalyticsChart.svelte';
	import AnalyticsBarList, { type BarListItem } from '#lib/components/AnalyticsBarList.svelte';
	import {
		ANALYTICS_RANGES,
		ANALYTICS_RANGE_SPECS,
		type AnalyticsDashboardPayload,
		type AnalyticsRange,
		type MetricDelta
	} from '#lib/analyticsTypes';
	import { formatIssueNumber } from '#lib/slug';
	import type { ContentType } from '#lib/contentModel';

	let { data } = $props();

	const initialAnalytics = untrack(() => data.analytics);

	let dashboard = $state<AnalyticsDashboardPayload>(initialAnalytics);
	let activeRange = $state<AnalyticsRange>(initialAnalytics.range);
	let demoMode = $state<boolean>(initialAnalytics.demo);
	let loading = $state(false);
	let refreshError = $state<string | null>(null);

	let sectionFilter = $state<'all' | ContentType | 'site'>('all');
	let pageQuery = $state('');
	let techTab = $state<'devices' | 'browsers' | 'os'>('devices');
	let dark = $state(false);

	$effect(() => {
		if (typeof document !== 'undefined') {
			dark = document.documentElement.getAttribute('data-theme') === 'dark';
		}
	});

	function toggleTheme() {
		dark = !dark;
		const next = dark ? 'dark' : 'light';
		document.documentElement.setAttribute('data-theme', next);
		try {
			localStorage.setItem('nyxta-blog-theme', next);
		} catch {}
	}

	const numberFmt = new Intl.NumberFormat('de-DE');

	let regionNames: Intl.DisplayNames | null = null;
	try {
		regionNames = new Intl.DisplayNames(['de'], { type: 'region' });
	} catch {
		regionNames = null;
	}

	function formatCountryLabel(code: string): string {
		const trimmed = code.trim().toUpperCase();
		if (/^[A-Z]{2}$/.test(trimmed) && regionNames) {
			try {
				const resolved = regionNames.of(trimmed);
				if (resolved) return resolved;
			} catch {}
		}
		return code;
	}

	function formatDeviceLabel(raw: string): string {
		const lower = raw.trim().toLowerCase();
		if (lower === 'desktop' || lower === 'laptop') return 'Desktop';
		if (lower === 'mobile') return 'Mobil';
		if (lower === 'tablet') return 'Tablet';
		return raw;
	}

	function formatDuration(seconds: number): string {
		const clean = Math.max(0, Math.round(seconds));
		if (clean < 60) return `${clean} s`;
		const mins = Math.floor(clean / 60);
		const rem = clean % 60;
		return `${mins} m ${String(rem).padStart(2, '0')} s`;
	}

	function formatDelta(
		delta: MetricDelta,
		options?: { suffix?: string; invertGood?: boolean }
	): { text: string; tone: 'up' | 'down' | 'flat' } | null {
		if (delta.changePct === null) return null;
		const suffix = options?.suffix ?? '%';
		const val = delta.changePct;
		if (val === 0) return { text: `0,0 ${suffix}`, tone: 'flat' };
		const sign = val > 0 ? '+' : '';
		const formatted = `${sign}${val.toFixed(1).replace('.', ',')} ${suffix}`;
		const isPositive = options?.invertGood ? val < 0 : val > 0;
		return { text: formatted, tone: isPositive ? 'up' : 'down' };
	}

	function formatFetchedTime(iso: string, tz: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '';
		try {
			return new Intl.DateTimeFormat('de-DE', {
				hour: '2-digit',
				minute: '2-digit',
				second: '2-digit',
				timeZone: tz
			}).format(d);
		} catch {
			return iso.slice(11, 19);
		}
	}

	function syncUrl(nextRange: AnalyticsRange, nextDemo: boolean) {
		if (typeof window === 'undefined') return;
		const url = new URL(window.location.href);
		url.searchParams.set('range', nextRange);
		if (nextDemo) url.searchParams.set('demo', '1');
		else url.searchParams.delete('demo');
		replaceState(url.pathname + url.search, {});
	}

	async function loadDashboard(nextRange: AnalyticsRange, nextDemo: boolean) {
		loading = true;
		refreshError = null;
		activeRange = nextRange;
		demoMode = nextDemo;
		syncUrl(nextRange, nextDemo);

		try {
			const params = new URLSearchParams({ range: nextRange });
			if (nextDemo) params.set('demo', '1');
			const res = await fetch(`/api/analytics?${params.toString()}`, {
				headers: { Accept: 'application/json' }
			});
			if (!res.ok) {
				refreshError = `Abruf fehlgeschlagen (HTTP ${res.status}).`;
				return;
			}
			const nextPayload = (await res.json()) as AnalyticsDashboardPayload;
			dashboard = nextPayload;
		} catch {
			refreshError = 'Verbindung zum Server fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	const filteredPages = $derived.by(() => {
		const q = pageQuery.trim().toLowerCase();
		return dashboard.pages.filter((row) => {
			if (sectionFilter !== 'all' && row.sectionKey !== sectionFilter) return false;
			if (!q) return true;
			return (
				row.title.toLowerCase().includes(q) ||
				row.path.toLowerCase().includes(q) ||
				(row.topic ?? '').toLowerCase().includes(q) ||
				row.sectionLabel.toLowerCase().includes(q)
			);
		});
	});

	const maxFilteredViews = $derived(
		filteredPages.reduce((acc, row) => (row.views > acc ? row.views : acc), 0)
	);

	const sectionBarItems = $derived<BarListItem[]>(
		dashboard.sections.map((sec) => ({
			label: sec.label,
			value: sec.views,
			sharePct: sec.sharePct,
			sublabel: `${sec.matchedPages} ${sec.matchedPages === 1 ? 'Seite' : 'Seiten'}`
		}))
	);

	const topicBarItems = $derived<BarListItem[]>(
		dashboard.topics.map((t) => ({
			label: t.topic,
			value: t.views,
			sharePct: t.sharePct,
			sublabel: `${t.pages} ${t.pages === 1 ? 'Inhalt' : 'Inhalte'}`
		}))
	);

	const referrerBarItems = $derived<BarListItem[]>(
		dashboard.referrers.map((r) => ({
			label: r.label,
			value: r.value,
			sharePct: r.sharePct
		}))
	);

	const countryBarItems = $derived<BarListItem[]>(
		dashboard.countries.map((c) => ({
			label: formatCountryLabel(c.label),
			value: c.value,
			sharePct: c.sharePct,
			sublabel: /^[A-Za-z]{2}$/.test(c.label) ? c.label.toUpperCase() : undefined
		}))
	);

	const activeTechItems = $derived.by<BarListItem[]>(() => {
		if (techTab === 'devices') {
			return dashboard.devices.map((d) => ({
				label: formatDeviceLabel(d.label),
				value: d.value,
				sharePct: d.sharePct
			}));
		}
		if (techTab === 'browsers') {
			return dashboard.browsers.map((b) => ({
				label: b.label,
				value: b.value,
				sharePct: b.sharePct
			}));
		}
		return dashboard.os.map((o) => ({
			label: o.label,
			value: o.value,
			sharePct: o.sharePct
		}));
	});

	const availableSections = $derived.by(() => {
		const out: Array<{ key: 'all' | ContentType | 'site'; label: string; count: number }> = [
			{ key: 'all', label: 'Alle', count: dashboard.pages.length }
		];
		for (const sec of dashboard.sections) {
			out.push({ key: sec.key, label: sec.label, count: sec.matchedPages });
		}
		return out;
	});
</script>

<svelte:head>
	<title>Statistik (Umami) — Redaktion — nyxta.dev</title>
</svelte:head>

<div class="analytics-shell">
	<div class="sig-rule" aria-hidden="true"></div>

	<header class="an-header">
		<div class="an-header-inner">
			<div class="an-header-left">
				<a href="/" class="an-brand" aria-label="nyxta.dev Startseite">
					<NyxtaLogo size="xs" decorative />
				</a>
				<span class="an-divider" aria-hidden="true"></span>
				<nav class="an-nav" aria-label="Redaktionsbereiche">
					<a href="/cms" class="an-nav-link">Redaktion</a>
					<a href="/cms/analytics" class="an-nav-link an-nav-link--active" aria-current="page">
						Statistik
					</a>
				</nav>
			</div>

			<div class="an-header-right">
				{#if dashboard.status === 'ready' && dashboard.summary}
					<span
						class="live-pill tabular"
						title="Aktive Besucher in den letzten 5 Minuten"
					>
						<span class="live-dot" aria-hidden="true"></span>
						{numberFmt.format(dashboard.summary.activeVisitors)} aktiv
					</span>
				{/if}

				{#if dashboard.demo}
					<span class="demo-pill">Beispieldaten</span>
				{/if}

				{#if dashboard.setup.dashboardUrl}
					<a
						href={dashboard.setup.dashboardUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="btn btn--ghost btn--sm"
					>
						Umami öffnen
					</a>
				{/if}

				<button
					type="button"
					class="icon-btn"
					aria-pressed={dark}
					aria-label={dark ? 'Hellen Modus aktivieren' : 'Dunklen Modus aktivieren'}
					title={dark ? 'Heller Modus' : 'Dunkler Modus'}
					onclick={toggleTheme}
				>
					{#if dark}
						<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="1.5" />
							<path
								d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M12.4 3.6l-1.05 1.05M4.65 11.35L3.6 12.4"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-linecap="round"
							/>
						</svg>
					{:else}
						<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8Z"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-linejoin="round"
							/>
						</svg>
					{/if}
				</button>

				<a href="/" class="icon-btn" title="Blog öffnen" aria-label="Zum Blog">
					<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M9.5 2.5h4v4M13.5 2.5L7.5 8.5M6.5 4h-3a1 1 0 0 0-1 1v7.5a1 1 0 0 0 1 1H11a1 1 0 0 0 1-1v-3"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</a>

				<form method="POST" action="/cms/auth/logout">
					<button
						type="submit"
						class="icon-btn icon-btn--danger"
						title="Abmelden ({data.session.author_name})"
						aria-label="Abmelden"
					>
						<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M6 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H6M10.5 11l3-3-3-3M13.5 8H6"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
					</button>
				</form>
			</div>
		</div>
	</header>

	<main id="main-content" class="an-main" tabindex="-1">
		<!-- Title & Controls Bar -->
		<div class="an-toolbar">
			<div class="an-title-block">
				<h1>Reichweite &amp; Nutzung</h1>
				<p class="an-subtitle tabular">
					<span>Umami First-Party-Proxy (<code>/stats/</code>)</span>
					{#if dashboard.setup.domains}
						<span aria-hidden="true">·</span>
						<span>{dashboard.setup.domains}</span>
					{/if}
					<span aria-hidden="true">·</span>
					<span>Stand {formatFetchedTime(dashboard.fetchedAt, dashboard.setup.timezone)}</span>
				</p>
			</div>

			<div class="an-controls">
				<div class="segmented" role="group" aria-label="Zeitraum wählen">
					{#each ANALYTICS_RANGES as r (r)}
						<button
							type="button"
							class="seg-btn"
							class:seg-btn--active={activeRange === r}
							aria-pressed={activeRange === r}
							disabled={loading}
							onclick={() => loadDashboard(r, demoMode)}
						>
							{ANALYTICS_RANGE_SPECS[r].shortLabel}
						</button>
					{/each}
				</div>

				<button
					type="button"
					class="btn btn--ghost btn--sm"
					disabled={loading}
					onclick={() => loadDashboard(activeRange, demoMode)}
				>
					{loading ? 'Lädt …' : 'Aktualisieren'}
				</button>
			</div>
		</div>

		{#if refreshError}
			<div class="notice notice--danger" role="alert">
				<p>{refreshError}</p>
			</div>
		{/if}

		{#if dashboard.demo}
			<div class="notice notice--demo" role="status">
				<div class="notice-body">
					<strong>Vorschau-Modus (Beispieldaten)</strong>
					<span>
						Die angezeigten Kennzahlen sind generierte Beispieldaten, verknüpft mit deinen echten
						Inhalten aus der Datenbank.
					</span>
				</div>
				<button
					type="button"
					class="btn btn--secondary btn--sm"
					disabled={loading}
					onclick={() => loadDashboard(activeRange, false)}
				>
					Vorschau beenden
				</button>
			</div>
		{/if}

		{#if dashboard.status === 'not_configured' || dashboard.status === 'missing_credentials'}
			<section class="setup-card" aria-label="Umami-Konfiguration">
				<div class="setup-head">
					<div>
						<h2>
							{dashboard.status === 'not_configured'
								? 'Umami ist noch nicht eingerichtet'
								: 'Umami-Tracking aktiv — API-Zugang für das Dashboard fehlt'}
						</h2>
						<p class="setup-lead">
							{#if dashboard.status === 'not_configured'}
								Sobald die selbst gehostete Umami-Instanz per Umgebungsvariable verbunden ist,
								erscheinen hier laufende Reichweiten-, Seiten- und Referrer-Auswertungen direkt im
								Redaktionssystem.
							{:else}
								Der cookiefreie First-Party-Proxy (<code>/stats/script.js</code> und
								<code>/stats/api/send</code>) ist aktiv. Für den Lesezugriff auf Kennzahlen und
								Diagramme fehlt lediglich ein API-Token oder ein Lese-Konto.
							{/if}
						</p>
					</div>

					<button
						type="button"
						class="btn btn--primary"
						disabled={loading}
						onclick={() => loadDashboard(activeRange, true)}
					>
						Vorschau mit Beispieldaten
					</button>
				</div>

				<div class="setup-checklist">
					<div class="check-item">
						<span
							class="status-dot"
							class:status-dot--live={dashboard.setup.trackingConfigured}
							class:status-dot--draft={!dashboard.setup.trackingConfigured}
						>
							{dashboard.setup.trackingConfigured ? 'Aktiv' : 'Offen'}
						</span>
						<div>
							<strong>1. First-Party-Erfassung (/stats/*)</strong>
							<p>
								Benötigt <code>UMAMI_INTERNAL_URL</code> und <code>UMAMI_WEBSITE_ID</code> (UUID).
								Optional <code>UMAMI_DOMAINS</code>.
							</p>
						</div>
					</div>

					<div class="check-item">
						<span
							class="status-dot"
							class:status-dot--live={dashboard.setup.apiConfigured}
							class:status-dot--draft={!dashboard.setup.apiConfigured}
						>
							{dashboard.setup.apiConfigured ? 'Aktiv' : 'Offen'}
						</span>
						<div>
							<strong>2. Dashboard-Lesezugriff (Umami REST-API)</strong>
							<p>
								Setze entweder <code>UMAMI_API_TOKEN</code> (empfohlen) oder
								<code>UMAMI_USERNAME</code> + <code>UMAMI_PASSWORD</code>. Optional
								<code>UMAMI_DASHBOARD_URL</code> für den direkten Sprung zur Umami-Oberfläche.
							</p>
						</div>
					</div>
				</div>

				<pre class="setup-code"><code>UMAMI_INTERNAL_URL=http://umami.tenant-root.svc.cozy.local:3000
UMAMI_WEBSITE_ID=00000000-0000-4000-8000-000000000000
UMAMI_API_TOKEN=umami_...
# alternativ:
# UMAMI_USERNAME=viewer
# UMAMI_PASSWORD=...</code></pre>
			</section>
		{:else if dashboard.status === 'error'}
			<section class="setup-card setup-card--error" role="alert">
				<div class="setup-head">
					<div>
						<h2>Umami-Daten konnten nicht geladen werden</h2>
						<p class="setup-lead">
							{dashboard.errorMessage || 'Unbekannter Fehler beim Abruf der Umami-API.'}
						</p>
					</div>
					<div class="error-actions">
						<button
							type="button"
							class="btn btn--primary"
							disabled={loading}
							onclick={() => loadDashboard(activeRange, false)}
						>
							Erneut versuchen
						</button>
						<button
							type="button"
							class="btn btn--ghost"
							disabled={loading}
							onclick={() => loadDashboard(activeRange, true)}
						>
							Beispieldaten anzeigen
						</button>
					</div>
				</div>
			</section>
		{:else if dashboard.summary}
			{@const s = dashboard.summary}
			{@const pvDelta = formatDelta(s.pageviews)}
			{@const visDelta = formatDelta(s.visitors)}
			{@const sessDelta = formatDelta(s.visits)}
			{@const bounceDelta = formatDelta(s.bounceRate, { suffix: 'Pp.', invertGood: true })}
			{@const durDelta = formatDelta(s.avgDurationSec)}

			<!-- Hero KPI Specification Strip -->
			<section class="kpi-strip" aria-label="Kennzahlen für {dashboard.rangeLabel}">
				<article class="kpi-card kpi-card--primary">
					<div class="kpi-label">Seitenaufrufe</div>
					<div class="kpi-value kpi-value--hero tabular">{numberFmt.format(s.pageviews.value)}</div>
					<div class="kpi-meta tabular">
						{#if pvDelta}
							<span class="delta delta--{pvDelta.tone}">{pvDelta.text}</span>
							<span>ggü. Vorzeitraum</span>
						{:else}
							<span>{dashboard.rangeLabel}</span>
						{/if}
					</div>
				</article>

				<article class="kpi-card">
					<div class="kpi-label">Besucher</div>
					<div class="kpi-value tabular">{numberFmt.format(s.visitors.value)}</div>
					<div class="kpi-meta tabular">
						{#if visDelta}
							<span class="delta delta--{visDelta.tone}">{visDelta.text}</span>
						{:else}
							<span>Eindeutig (cookiefrei)</span>
						{/if}
					</div>
				</article>

				<article class="kpi-card">
					<div class="kpi-label">Sitzungen</div>
					<div class="kpi-value tabular">{numberFmt.format(s.visits.value)}</div>
					<div class="kpi-meta tabular">
						{#if sessDelta}
							<span class="delta delta--{sessDelta.tone}">{sessDelta.text}</span>
						{:else}
							<span>
								{s.visits.value > 0
									? `${(s.pageviews.value / s.visits.value).toFixed(1).replace('.', ',')} Seiten / Sitzung`
									: '—'}
							</span>
						{/if}
					</div>
				</article>

				<article class="kpi-card">
					<div class="kpi-label">Absprungrate</div>
					<div class="kpi-value tabular">{s.bounceRate.value.toFixed(1).replace('.', ',')} %</div>
					<div class="kpi-meta tabular">
						{#if bounceDelta}
							<span class="delta delta--{bounceDelta.tone}">{bounceDelta.text}</span>
						{:else}
							<span>Einzelseiten-Besuche</span>
						{/if}
					</div>
				</article>

				<article class="kpi-card">
					<div class="kpi-label">Ø Verweildauer</div>
					<div class="kpi-value tabular">{formatDuration(s.avgDurationSec.value)}</div>
					<div class="kpi-meta tabular">
						{#if durDelta}
							<span class="delta delta--{durDelta.tone}">{durDelta.text}</span>
						{:else}
							<span>Pro Sitzung</span>
						{/if}
					</div>
				</article>
			</section>

			<!-- Focal Point: Time Series Chart -->
			<AnalyticsChart
				series={dashboard.series}
				unit={dashboard.unit}
				timezone={dashboard.setup.timezone}
			/>

			<!-- Asymmetric 2-Column Editorial Grid -->
			<div class="an-grid">
				<!-- Left Column: Content Performance & Library Breakdown -->
				<div class="an-col-main">
					<section class="panel" aria-label="Meistgelesene Inhalte">
						<div class="panel-head panel-head--stack">
							<div class="panel-head-row">
								<div>
									<h2>Meistgelesene Inhalte</h2>
									<p class="panel-sub">
										Automatisch mit Titeln, Ausgabennummern und Redaktions-Links verknüpft
									</p>
								</div>
								<input
									type="search"
									class="filter-input"
									bind:value={pageQuery}
									placeholder="Titel, Pfad oder Thema filtern …"
									aria-label="Seiten filtern"
								/>
							</div>

							{#if availableSections.length > 1}
								<div class="section-pills" role="group" aria-label="Nach Bereich filtern">
									{#each availableSections as sec (sec.key)}
										<button
											type="button"
											class="topic-tag"
											class:topic-tag--active={sectionFilter === sec.key}
											aria-pressed={sectionFilter === sec.key}
											onclick={() => (sectionFilter = sec.key)}
										>
											{sec.label}
											<span class="pill-count tabular">{sec.count}</span>
										</button>
									{/each}
								</div>
							{/if}
						</div>

						{#if filteredPages.length === 0}
							<p class="panel-empty">
								{dashboard.pages.length === 0
									? 'In diesem Zeitraum wurden noch keine Seitenaufrufe erfasst.'
									: 'Keine Einträge für den aktuellen Filter.'}
							</p>
						{:else}
							<div class="pages-list">
								{#each filteredPages as row (row.path)}
									{@const fillPct =
										maxFilteredViews > 0 ? Math.max(2, (row.views / maxFilteredViews) * 100) : 0}
									<div class="page-row">
										<div class="page-bar" aria-hidden="true" style="width: {fillPct.toFixed(1)}%"></div>
										<div class="page-row-inner">
											<div class="page-gutter tabular">
												{#if row.issueNumber !== null}
													{formatIssueNumber(row.issueNumber)}
												{:else}
													—
												{/if}
											</div>

											<div class="page-info">
												<div class="page-title-line">
													<a
														href={row.publicUrl}
														target="_blank"
														rel="noopener noreferrer"
														class="page-title"
													>
														{row.title}
													</a>
													<span class="page-type">{row.sectionLabel}</span>
													{#if row.topic}
														<span class="page-topic">{row.topic}</span>
													{/if}
												</div>
												<div class="page-path-line">
													<code>{row.path}</code>
													{#if row.editUrl}
														<a href={row.editUrl} class="page-edit-link">Im CMS öffnen</a>
													{/if}
												</div>
											</div>

											<div class="page-stats tabular">
												<span class="page-views">{numberFmt.format(row.views)}</span>
												<span class="page-share">{row.sharePct.toFixed(1).replace('.', ',')} %</span>
											</div>
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</section>

					<div class="sub-grid">
						<section class="panel" aria-label="Aufrufe nach Bibliotheksbereich">
							<div class="panel-head">
								<h2>Bibliotheksbereiche</h2>
							</div>
							<AnalyticsBarList
								items={sectionBarItems}
								valueLabel="Aufrufe nach Bereich"
								emptyText="Noch keine Bereichszuordnung vorhanden."
							/>
						</section>

						<section class="panel" aria-label="Aufrufe nach Thema">
							<div class="panel-head">
								<h2>Themen</h2>
							</div>
							<AnalyticsBarList
								items={topicBarItems}
								valueLabel="Aufrufe nach Thema"
								emptyText="Noch keine Themen-Aufrufe zugeordnet."
							/>
						</section>
					</div>
				</div>

				<!-- Right Rail: Referrers, Technology & Countries -->
				<div class="an-col-side">
					<section class="panel" aria-label="Herkunft und Referrer">
						<div class="panel-head">
							<h2>Herkunft (Referrer)</h2>
						</div>
						<AnalyticsBarList
							items={referrerBarItems}
							valueLabel="Referrer"
							emptyText="Keine Referrer im Zeitraum."
						/>
					</section>

					<section class="panel" aria-label="Technik und Endgeräte">
						<div class="panel-head panel-head--inline">
							<h2>Technik</h2>
							<div class="mini-seg" role="group" aria-label="Technik-Dimension">
								<button
									type="button"
									class="mini-seg-btn"
									class:mini-seg-btn--active={techTab === 'devices'}
									onclick={() => (techTab = 'devices')}
								>
									Geräte
								</button>
								<button
									type="button"
									class="mini-seg-btn"
									class:mini-seg-btn--active={techTab === 'browsers'}
									onclick={() => (techTab = 'browsers')}
								>
									Browser
								</button>
								<button
									type="button"
									class="mini-seg-btn"
									class:mini-seg-btn--active={techTab === 'os'}
									onclick={() => (techTab = 'os')}
								>
									Systeme
								</button>
							</div>
						</div>
						<AnalyticsBarList
							items={activeTechItems}
							valueLabel="Technik"
							emptyText="Keine Technikdaten im Zeitraum."
						/>
					</section>

					<section class="panel" aria-label="Länder">
						<div class="panel-head">
							<h2>Länder</h2>
						</div>
						<AnalyticsBarList
							items={countryBarItems}
							valueLabel="Länder"
							emptyText="Keine Länderdaten im Zeitraum."
						/>
					</section>
				</div>
			</div>
		{/if}

		<!-- Editorial & Privacy Status Footer -->
		<footer class="an-footnote tabular">
			<div class="footnote-group">
				<span>
					Bibliothek: <strong>{data.libraryCounts.published}</strong> veröffentlicht,
					<strong>{data.libraryCounts.review}</strong> in Prüfung,
					<strong>{data.libraryCounts.draft}</strong> Entwürfe
				</span>
			</div>
			<div class="footnote-group">
				<span>Datenschutz: Cookiefrei · Query &amp; Hash gekürzt · DNT/Sec-GPC &amp; Redaktion ausgeschlossen</span>
			</div>
		</footer>
	</main>
</div>

<style>
	.analytics-shell {
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		background-color: var(--bg-page);
		color: var(--ink-primary);
	}

	/* Header */
	.an-header {
		position: sticky;
		top: 0;
		z-index: 30;
		background-color: var(--bg-page);
		border-bottom: 1px solid var(--line-hairline);
	}

	.an-header-inner {
		max-width: calc(var(--container-max) + 96px);
		margin: 0 auto;
		padding: 0 var(--space-12);
		height: 58px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
	}

	.an-header-left,
	.an-header-right {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
	}

	.an-brand {
		display: inline-flex;
		align-items: center;
		min-height: 36px;
	}

	.an-divider {
		width: 1px;
		height: 18px;
		background-color: var(--line-hairline);
	}

	.an-nav {
		display: inline-flex;
		align-items: center;
		gap: var(--space-4);
	}

	.an-nav-link {
		position: relative;
		padding: 6px 0;
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-secondary);
		transition: color 140ms var(--ease);
	}

	.an-nav-link:hover {
		color: var(--ink-primary);
	}

	.an-nav-link--active {
		color: var(--ink-primary);
		font-weight: 600;
	}

	.an-nav-link--active::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 2px;
		background-color: var(--accent);
	}

	.live-pill {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		height: 28px;
		padding: 0 10px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-primary);
		white-space: nowrap;
	}

	.live-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background-color: var(--status-live);
		flex: none;
	}

	.demo-pill {
		display: inline-flex;
		align-items: center;
		height: 28px;
		padding: 0 10px;
		border: 1px solid var(--status-draft);
		border-radius: var(--radius-xs);
		font-size: 11.5px;
		font-weight: 600;
		color: var(--status-draft);
		white-space: nowrap;
	}

	.btn--sm {
		height: 32px;
		padding: 0 12px;
		font-size: 12.5px;
	}

	.icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--ink-secondary);
		cursor: pointer;
		transition:
			background-color 140ms var(--ease),
			color 140ms var(--ease),
			border-color 140ms var(--ease);
	}

	.icon-btn:hover {
		background-color: var(--bg-subtle);
		color: var(--ink-primary);
	}

	.icon-btn--danger:hover {
		color: var(--status-danger);
		background-color: var(--danger-soft);
	}

	/* Main Workspace */
	.an-main {
		flex: 1 0 auto;
		width: 100%;
		max-width: calc(var(--container-max) + 96px);
		margin: 0 auto;
		padding: var(--space-8) var(--space-12) var(--space-12);
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
	}

	.an-main:focus {
		outline: none;
	}

	.an-toolbar {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: var(--space-5);
		flex-wrap: wrap;
		padding-bottom: var(--space-5);
		border-bottom: 1px solid var(--line-hairline);
	}

	.an-title-block h1 {
		font-size: 28px;
		font-weight: 600;
		letter-spacing: -0.025em;
		line-height: 1.15;
		color: var(--ink-primary);
	}

	.an-subtitle {
		margin-top: 6px;
		font-size: 13px;
		color: var(--ink-muted);
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
	}

	.an-subtitle code {
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.an-controls {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		flex-wrap: wrap;
	}

	.segmented {
		display: inline-flex;
		align-items: center;
		padding: 3px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		gap: 2px;
	}

	.seg-btn {
		height: 28px;
		padding: 0 10px;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
		white-space: nowrap;
		transition:
			background-color 140ms var(--ease),
			color 140ms var(--ease),
			border-color 140ms var(--ease);
	}

	.seg-btn:hover:not(:disabled) {
		color: var(--ink-primary);
	}

	.seg-btn--active {
		background-color: var(--bg-page);
		border-color: var(--line-hairline);
		color: var(--accent);
		font-weight: 600;
	}

	/* Notices */
	.notice {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		flex-wrap: wrap;
		padding: 12px 16px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		font-size: 13px;
	}

	.notice--demo {
		background-color: var(--bg-subtle);
		border-left: 3px solid var(--status-draft);
	}

	.notice--danger {
		background-color: var(--danger-soft);
		border-color: var(--status-danger);
		color: var(--status-danger);
	}

	.notice-body {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.notice-body strong {
		font-weight: 600;
		color: var(--ink-primary);
	}

	.notice-body span {
		color: var(--ink-secondary);
	}

	/* Setup / Error Card */
	.setup-card {
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		padding: var(--space-6);
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.setup-card--error {
		border-color: var(--status-danger);
	}

	.setup-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-5);
		flex-wrap: wrap;
	}

	.setup-head h2 {
		font-size: 18px;
		font-weight: 600;
		letter-spacing: -0.015em;
		color: var(--ink-primary);
	}

	.setup-lead {
		margin-top: 6px;
		max-width: 68ch;
		font-size: 14px;
		line-height: 1.6;
		color: var(--ink-secondary);
	}

	.setup-lead code,
	.check-item code {
		font-family: var(--font-mono);
		font-size: 12px;
		padding: 1px 5px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		color: var(--ink-primary);
	}

	.setup-checklist {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-4);
		padding-top: var(--space-4);
		border-top: 1px solid var(--line-hairline);
	}

	.check-item {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		padding: var(--space-4);
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
	}

	.check-item strong {
		display: block;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--ink-primary);
		margin-bottom: 4px;
	}

	.check-item p {
		font-size: 13px;
		line-height: 1.55;
		color: var(--ink-secondary);
	}

	.setup-code {
		padding: var(--space-4);
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		font-family: var(--font-mono);
		font-size: 12.5px;
		line-height: 1.65;
		color: var(--ink-primary);
		overflow-x: auto;
	}

	.error-actions {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
	}

	/* KPI Strip */
	.kpi-strip {
		display: grid;
		grid-template-columns: 1.25fr repeat(4, minmax(0, 1fr));
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		overflow: hidden;
	}

	.kpi-card {
		padding: var(--space-5);
		display: flex;
		flex-direction: column;
		gap: 6px;
		border-right: 1px solid var(--line-hairline);
	}

	.kpi-card:last-child {
		border-right: 0;
	}

	.kpi-card--primary {
		border-top: 2px solid var(--accent);
		background-color: var(--bg-subtle);
	}

	.kpi-label {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-muted);
	}

	.kpi-value {
		font-size: 24px;
		font-weight: 600;
		letter-spacing: -0.02em;
		line-height: 1.15;
		color: var(--ink-primary);
	}

	.kpi-value--hero {
		font-size: 32px;
		letter-spacing: -0.03em;
		color: var(--accent);
	}

	.kpi-meta {
		font-size: 12px;
		color: var(--ink-muted);
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
	}

	.delta {
		font-weight: 600;
	}

	.delta--up {
		color: var(--status-live);
	}

	.delta--down {
		color: var(--status-danger);
	}

	.delta--flat {
		color: var(--ink-muted);
	}

	/* Main 2-Column Editorial Grid */
	.an-grid {
		display: grid;
		grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
		gap: var(--space-6);
		align-items: start;
	}

	.an-col-main,
	.an-col-side {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
		min-width: 0;
	}

	.sub-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-6);
	}

	.panel {
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		padding: var(--space-5);
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.panel-head {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.panel-head--stack {
		gap: var(--space-3);
	}

	.panel-head--inline {
		flex-direction: row;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
	}

	.panel-head-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
	}

	.panel-head h2 {
		font-size: 14px;
		font-weight: 600;
		color: var(--ink-primary);
		line-height: 1.3;
	}

	.panel-sub {
		font-size: 12.5px;
		color: var(--ink-muted);
		margin-top: 2px;
	}

	.panel-empty {
		font-size: 13px;
		color: var(--ink-muted);
		padding: var(--space-5) 0;
	}

	.filter-input {
		height: 32px;
		min-width: 220px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12.5px;
		color: var(--ink-primary);
	}

	.filter-input::placeholder {
		color: var(--ink-muted);
	}

	.section-pills {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
	}

	.pill-count {
		margin-left: 6px;
		font-size: 11px;
		opacity: 0.72;
	}

	/* Enriched Pages List */
	.pages-list {
		display: flex;
		flex-direction: column;
		border-top: 1px solid var(--line-hairline);
	}

	.page-row {
		position: relative;
		border-bottom: 1px solid var(--line-hairline);
		overflow: hidden;
	}

	.page-row:last-child {
		border-bottom: 0;
	}

	.page-bar {
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		background-color: var(--bg-subtle);
		pointer-events: none;
		transition: width 220ms var(--ease);
	}

	.page-row:first-child .page-bar {
		background-color: var(--accent-soft);
	}

	.page-row-inner {
		position: relative;
		z-index: 1;
		display: grid;
		grid-template-columns: 44px minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-3);
		padding: 10px 10px 10px 4px;
	}

	.page-gutter {
		font-size: 12px;
		font-weight: 600;
		color: var(--accent);
		text-align: right;
		padding-right: 4px;
	}

	.page-info {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	.page-title-line {
		display: flex;
		align-items: baseline;
		gap: 8px;
		flex-wrap: wrap;
		min-width: 0;
	}

	.page-title {
		font-size: 13.5px;
		font-weight: 600;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 100%;
	}

	.page-title:hover {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.page-type {
		font-size: 11px;
		font-weight: 500;
		padding: 1px 6px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		color: var(--ink-secondary);
		white-space: nowrap;
	}

	.page-topic {
		font-size: 11.5px;
		color: var(--ink-muted);
		white-space: nowrap;
	}

	.page-path-line {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}

	.page-path-line code {
		font-family: var(--font-mono);
		font-size: 11.5px;
		color: var(--ink-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.page-edit-link {
		font-size: 11.5px;
		font-weight: 500;
		color: var(--accent);
		white-space: nowrap;
		flex: none;
	}

	.page-edit-link:hover {
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.page-stats {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 2px;
		flex: none;
	}

	.page-views {
		font-size: 14px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.page-share {
		font-size: 11.5px;
		color: var(--ink-muted);
	}

	/* Mini segmented control for Technology card */
	.mini-seg {
		display: inline-flex;
		padding: 2px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		gap: 2px;
	}

	.mini-seg-btn {
		height: 24px;
		padding: 0 8px;
		border: 0;
		border-radius: 2px;
		background: transparent;
		font-size: 11.5px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.mini-seg-btn:hover {
		color: var(--ink-primary);
	}

	.mini-seg-btn--active {
		background-color: var(--bg-page);
		color: var(--accent);
		font-weight: 600;
	}

	/* Footnote */
	.an-footnote {
		margin-top: var(--space-2);
		padding-top: var(--space-4);
		border-top: 1px solid var(--line-hairline);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		flex-wrap: wrap;
		font-size: 12px;
		color: var(--ink-muted);
	}

	.an-footnote strong {
		color: var(--ink-secondary);
		font-weight: 600;
	}

	@media (max-width: 1080px) {
		.kpi-strip {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.kpi-card--primary {
			grid-column: 1 / -1;
			border-right: 0;
			border-bottom: 1px solid var(--line-hairline);
		}
		.kpi-card {
			border-bottom: 1px solid var(--line-hairline);
		}
		.an-grid {
			grid-template-columns: 1fr;
		}
	}

	@media (max-width: 960px) {
		.an-header-inner {
			padding: 0 var(--space-5);
		}
		.an-main {
			padding: var(--space-6) var(--space-5) var(--space-10);
		}
		.setup-checklist,
		.sub-grid {
			grid-template-columns: 1fr;
		}
	}

	@media (max-width: 640px) {
		.live-pill {
			display: none;
		}
		.filter-input {
			width: 100%;
			min-width: 0;
		}
		.page-row-inner {
			grid-template-columns: 32px minmax(0, 1fr) auto;
			gap: var(--space-2);
		}
	}
</style>
