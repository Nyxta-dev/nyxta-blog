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
		type ArticlePerformanceRow,
		type MetricDelta
	} from '#lib/analyticsTypes';
	import { formatGermanDate, formatIssueNumber } from '#lib/slug';
	import { CONTENT_TYPES, SECTION_CONFIGS, type ContentType } from '#lib/contentModel';

	let { data } = $props();

	const initialAnalytics = untrack(() => data.analytics);

	type ContentViewTab = 'articles' | 'pages';
	type ActivityFilter = 'all' | 'active' | 'zero';
	type ArticleSortKey =
		| 'totalViews'
		| 'last7dViews'
		| 'trend'
		| 'rangeViews'
		| 'publishedAt'
		| 'title';

	let dashboard = $state<AnalyticsDashboardPayload>(initialAnalytics);
	let activeRange = $state<AnalyticsRange>(initialAnalytics.range);
	let demoMode = $state<boolean>(initialAnalytics.demo);
	let loading = $state(false);
	let refreshError = $state<string | null>(null);

	let contentView = $state<ContentViewTab>('articles');
	let sectionFilter = $state<'all' | ContentType | 'site'>('all');
	let activityFilter = $state<ActivityFilter>('all');
	let pageQuery = $state(untrack(() => data.initialQuery ?? ''));
	let sortKey = $state<ArticleSortKey>('totalViews');
	let sortDir = $state<'asc' | 'desc'>('desc');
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

	function formatArticleTrend(
		last7dViews: number,
		prev7dViews: number,
		weekTrendPct: number | null
	): { text: string; tone: 'up' | 'down' | 'flat' | 'new'; title: string } {
		const prevLabel = `Vorwoche: ${numberFmt.format(prev7dViews)} ${prev7dViews === 1 ? 'Aufruf' : 'Aufrufe'}`;
		if (prev7dViews === 0 && last7dViews > 0) {
			return { text: 'Neu', tone: 'new', title: `${prevLabel} · neu in den letzten 7 Tagen` };
		}
		if (last7dViews === 0 && prev7dViews === 0) {
			return { text: '—', tone: 'flat', title: 'Keine Aufrufe in den letzten 14 Tagen' };
		}
		if (weekTrendPct === null) {
			return { text: '—', tone: 'flat', title: prevLabel };
		}
		if (weekTrendPct === 0) {
			return { text: '0 %', tone: 'flat', title: prevLabel };
		}
		const sign = weekTrendPct > 0 ? '+' : '';
		const formatted = `${sign}${weekTrendPct.toFixed(1).replace('.', ',')} %`;
		return {
			text: formatted,
			tone: weekTrendPct > 0 ? 'up' : 'down',
			title: prevLabel
		};
	}

	function toggleSort(key: ArticleSortKey) {
		if (sortKey === key) {
			sortDir = sortDir === 'desc' ? 'asc' : 'desc';
			return;
		}
		sortKey = key;
		sortDir = key === 'title' ? 'asc' : 'desc';
	}

	function ariaSortFor(key: ArticleSortKey): 'ascending' | 'descending' | 'none' {
		if (sortKey !== key) return 'none';
		return sortDir === 'asc' ? 'ascending' : 'descending';
	}

	function trendSortScore(row: ArticlePerformanceRow): number {
		if (row.prev7dViews === 0 && row.last7dViews > 0) {
			return 1_000_000 + row.last7dViews;
		}
		if (row.last7dViews === 0 && row.prev7dViews === 0) {
			return -1_000_000;
		}
		return row.weekTrendPct ?? -999_999;
	}

	const showRangeColumn = $derived(dashboard.range !== 'all' && dashboard.range !== '7d');

	$effect(() => {
		if (!showRangeColumn && sortKey === 'rangeViews') {
			sortKey = dashboard.range === '7d' ? 'last7dViews' : 'totalViews';
			sortDir = 'desc';
		}
	});

	const filteredArticles = $derived.by(() => {
		const q = pageQuery.trim().toLowerCase();
		const filtered = dashboard.articles.filter((row) => {
			if (sectionFilter !== 'all' && sectionFilter !== 'site' && row.sectionKey !== sectionFilter) {
				return false;
			}
			if (activityFilter === 'active' && row.totalViews <= 0) return false;
			if (activityFilter === 'zero' && row.totalViews > 0) return false;
			if (!q) return true;
			return (
				row.title.toLowerCase().includes(q) ||
				row.slug.toLowerCase().includes(q) ||
				row.publicUrl.toLowerCase().includes(q) ||
				(row.topic ?? '').toLowerCase().includes(q) ||
				row.sectionLabel.toLowerCase().includes(q)
			);
		});

		const dir = sortDir === 'asc' ? 1 : -1;
		return [...filtered].sort((a, b) => {
			if (sortKey === 'title') {
				return a.title.localeCompare(b.title, 'de') * dir;
			}
			if (sortKey === 'publishedAt') {
				const da = a.publishedAt ?? '';
				const db = b.publishedAt ?? '';
				if (da !== db) return da.localeCompare(db) * dir;
				return b.totalViews - a.totalViews;
			}
			if (sortKey === 'trend') {
				const diff = trendSortScore(a) - trendSortScore(b);
				if (diff !== 0) return diff * dir;
				return b.last7dViews - a.last7dViews;
			}
			const av =
				sortKey === 'totalViews'
					? a.totalViews
					: sortKey === 'last7dViews'
						? a.last7dViews
						: a.rangeViews;
			const bv =
				sortKey === 'totalViews'
					? b.totalViews
					: sortKey === 'last7dViews'
						? b.last7dViews
						: b.rangeViews;
			if (av !== bv) return (av - bv) * dir;
			if (b.totalViews !== a.totalViews) return b.totalViews - a.totalViews;
			return a.title.localeCompare(b.title, 'de');
		});
	});

	const maxArticleTotalViews = $derived(
		filteredArticles.reduce((acc, row) => (row.totalViews > acc ? row.totalViews : acc), 0)
	);

	const maxArticleLast7dViews = $derived(
		filteredArticles.reduce((acc, row) => (row.last7dViews > acc ? row.last7dViews : acc), 0)
	);

	const zeroViewArticleCount = $derived(
		dashboard.articles.filter((row) => row.totalViews === 0).length
	);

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

	const availableArticleSections = $derived.by(() => {
		const counts = new Map<ContentType, number>();
		for (const row of dashboard.articles) {
			counts.set(row.sectionKey, (counts.get(row.sectionKey) ?? 0) + 1);
		}
		const out: Array<{ key: 'all' | ContentType; label: string; count: number }> = [
			{ key: 'all', label: 'Alle', count: dashboard.articles.length }
		];
		for (const type of CONTENT_TYPES) {
			const count = counts.get(type) ?? 0;
			if (count > 0) {
				out.push({ key: type, label: SECTION_CONFIGS[type].label, count });
			}
		}
		return out;
	});

	const availablePageSections = $derived.by(() => {
		const out: Array<{ key: 'all' | ContentType | 'site'; label: string; count: number }> = [
			{ key: 'all', label: 'Alle', count: dashboard.pages.length }
		];
		for (const sec of dashboard.sections) {
			out.push({ key: sec.key, label: sec.label, count: sec.matchedPages });
		}
		return out;
	});

	const activeSectionOptions = $derived(
		contentView === 'articles' ? availableArticleSections : availablePageSections
	);

	function switchContentView(next: ContentViewTab) {
		contentView = next;
		if (next === 'articles' && sectionFilter === 'site') {
			sectionFilter = 'all';
		}
	}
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

			<!-- Full-Width Content & Article Performance Table -->
			{@const totalsTrend = formatArticleTrend(
				dashboard.articleTotals.totalViewsLast7d,
				dashboard.articleTotals.totalViewsPrev7d,
				dashboard.articleTotals.weekTrendPct
			)}
			<section class="panel panel--articles" aria-label="Artikel- und Seitenstatistik">
				<div class="panel-head panel-head--stack">
					<div class="panel-head-row">
						<div class="panel-title-block">
							<div class="view-tabs" role="tablist" aria-label="Inhaltsansicht">
								<button
									type="button"
									role="tab"
									class="view-tab"
									class:view-tab--active={contentView === 'articles'}
									aria-selected={contentView === 'articles'}
									onclick={() => switchContentView('articles')}
								>
									Alle Artikel
									<span class="view-tab-count tabular">{dashboard.articles.length}</span>
								</button>
								<button
									type="button"
									role="tab"
									class="view-tab"
									class:view-tab--active={contentView === 'pages'}
									aria-selected={contentView === 'pages'}
									onclick={() => switchContentView('pages')}
								>
									Alle Seiten ({ANALYTICS_RANGE_SPECS[dashboard.range].shortLabel})
									<span class="view-tab-count tabular">{dashboard.pages.length}</span>
								</button>
							</div>
							{#if contentView === 'articles'}
								<p class="panel-sub tabular">
									<span>
										<strong>{numberFmt.format(dashboard.articleTotals.totalViewsAllTime)}</strong>
										Artikel-Aufrufe gesamt
									</span>
									<span aria-hidden="true">·</span>
									<span>
										<strong>{numberFmt.format(dashboard.articleTotals.totalViewsLast7d)}</strong>
										in den letzten 7 Tagen
										{#if totalsTrend.text !== '—'}
											<span class="inline-delta delta--{totalsTrend.tone}" title={totalsTrend.title}>
												({totalsTrend.text})
											</span>
										{/if}
									</span>
									<span aria-hidden="true">·</span>
									<span>
										{dashboard.articleTotals.withViewsAllTime} von {dashboard.articleTotals.publishedCount} Artikeln mit Aufrufen
									</span>
								</p>
							{:else}
								<p class="panel-sub">
									Alle erfassten URLs inklusive Startseite, Suche und Übersichtsseiten im Zeitraum „{dashboard.rangeLabel}“
								</p>
							{/if}
						</div>

						<div class="table-filters-right">
							{#if contentView === 'articles'}
								<div class="mini-seg" role="group" aria-label="Nach Aktivität filtern">
									<button
										type="button"
										class="mini-seg-btn"
										class:mini-seg-btn--active={activityFilter === 'all'}
										aria-pressed={activityFilter === 'all'}
										onclick={() => (activityFilter = 'all')}
									>
										Alle
									</button>
									<button
										type="button"
										class="mini-seg-btn"
										class:mini-seg-btn--active={activityFilter === 'active'}
										aria-pressed={activityFilter === 'active'}
										onclick={() => (activityFilter = 'active')}
									>
										Mit Aufrufen
									</button>
									<button
										type="button"
										class="mini-seg-btn"
										class:mini-seg-btn--active={activityFilter === 'zero'}
										aria-pressed={activityFilter === 'zero'}
										onclick={() => (activityFilter = 'zero')}
									>
										0 Aufrufe ({zeroViewArticleCount})
									</button>
								</div>
							{/if}

							<input
								type="search"
								class="filter-input"
								bind:value={pageQuery}
								placeholder="Titel, Pfad oder Thema filtern …"
								aria-label="Inhalte filtern"
							/>
						</div>
					</div>

					{#if activeSectionOptions.length > 1}
						<div class="section-pills" role="group" aria-label="Nach Bereich filtern">
							{#each activeSectionOptions as sec (sec.key)}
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

				{#if contentView === 'articles'}
					{#if filteredArticles.length === 0}
						<p class="panel-empty">
							{dashboard.articles.length === 0
								? 'Noch keine veröffentlichten Artikel in der Bibliothek vorhanden.'
								: 'Keine Artikel entsprechen dem aktuellen Filter.'}
						</p>
					{:else}
						<div class="article-table-wrap">
							<table class="article-table">
								<thead>
									<tr>
										<th scope="col" class="col-article" aria-sort={ariaSortFor('title')}>
											<button
												type="button"
												class="sort-btn"
												class:sort-btn--active={sortKey === 'title'}
												onclick={() => toggleSort('title')}
											>
												<span>Artikel</span>
												{#if sortKey === 'title'}
													<span class="sort-dir" aria-hidden="true">{sortDir === 'asc' ? '↑' : '↓'}</span>
												{/if}
											</button>
										</th>
										<th scope="col" class="col-num" aria-sort={ariaSortFor('totalViews')}>
											<button
												type="button"
												class="sort-btn sort-btn--num"
												class:sort-btn--active={sortKey === 'totalViews'}
												onclick={() => toggleSort('totalViews')}
											>
												<span>Gesamt</span>
												{#if sortKey === 'totalViews'}
													<span class="sort-dir" aria-hidden="true">{sortDir === 'asc' ? '↑' : '↓'}</span>
												{/if}
											</button>
										</th>
										<th scope="col" class="col-num" aria-sort={ariaSortFor('last7dViews')}>
											<button
												type="button"
												class="sort-btn sort-btn--num"
												class:sort-btn--active={sortKey === 'last7dViews'}
												onclick={() => toggleSort('last7dViews')}
											>
												<span>Letzte 7 Tage</span>
												{#if sortKey === 'last7dViews'}
													<span class="sort-dir" aria-hidden="true">{sortDir === 'asc' ? '↑' : '↓'}</span>
												{/if}
											</button>
										</th>
										<th scope="col" class="col-trend" aria-sort={ariaSortFor('trend')}>
											<button
												type="button"
												class="sort-btn sort-btn--num"
												class:sort-btn--active={sortKey === 'trend'}
												onclick={() => toggleSort('trend')}
												title="Veränderung gegenüber der Vorwoche (Tag -14 bis -7)"
											>
												<span>Trend</span>
												{#if sortKey === 'trend'}
													<span class="sort-dir" aria-hidden="true">{sortDir === 'asc' ? '↑' : '↓'}</span>
												{/if}
											</button>
										</th>
										{#if showRangeColumn}
											<th scope="col" class="col-num" aria-sort={ariaSortFor('rangeViews')}>
												<button
													type="button"
													class="sort-btn sort-btn--num"
													class:sort-btn--active={sortKey === 'rangeViews'}
													onclick={() => toggleSort('rangeViews')}
												>
													<span>{ANALYTICS_RANGE_SPECS[dashboard.range].shortLabel}</span>
													{#if sortKey === 'rangeViews'}
														<span class="sort-dir" aria-hidden="true">{sortDir === 'asc' ? '↑' : '↓'}</span>
													{/if}
												</button>
											</th>
										{/if}
										<th scope="col" class="col-date" aria-sort={ariaSortFor('publishedAt')}>
											<button
												type="button"
												class="sort-btn sort-btn--num"
												class:sort-btn--active={sortKey === 'publishedAt'}
												onclick={() => toggleSort('publishedAt')}
											>
												<span>Veröffentlicht</span>
												{#if sortKey === 'publishedAt'}
													<span class="sort-dir" aria-hidden="true">{sortDir === 'asc' ? '↑' : '↓'}</span>
												{/if}
											</button>
										</th>
									</tr>
								</thead>
								<tbody>
									{#each filteredArticles as row (row.postId)}
										{@const trend = formatArticleTrend(row.last7dViews, row.prev7dViews, row.weekTrendPct)}
										{@const totalPct =
											maxArticleTotalViews > 0 && row.totalViews > 0
												? Math.max(3, (row.totalViews / maxArticleTotalViews) * 100)
												: 0}
										{@const weekPct =
											maxArticleLast7dViews > 0 && row.last7dViews > 0
												? Math.max(3, (row.last7dViews / maxArticleLast7dViews) * 100)
												: 0}
										<tr class="art-row" class:art-row--quiet={row.totalViews === 0}>
											<td class="cell-article">
												<div class="art-identity">
													<span class="page-gutter tabular">
														{row.issueNumber !== null ? formatIssueNumber(row.issueNumber) : '—'}
													</span>
													<div class="page-info">
														<div class="page-title-line">
															<a
																href={row.publicUrl}
																target="_blank"
																rel="noopener noreferrer"
																class="page-title"
																title={row.title}
															>
																{row.title}
															</a>
															<span class="page-type">{row.sectionLabel}</span>
															{#if row.topic}
																<span class="page-topic">{row.topic}</span>
															{/if}
														</div>
														<div class="page-path-line">
															<code>{row.publicUrl}</code>
															<a href={row.editUrl} class="page-edit-link">Im CMS öffnen</a>
														</div>
													</div>
												</div>
											</td>

											<td class="cell-num tabular" data-label="Gesamt">
												<div class="metric-cell">
													<span
														class="metric-main"
														class:metric-main--zero={row.totalViews === 0}
													>
														{numberFmt.format(row.totalViews)}
													</span>
													<span class="metric-meter" aria-hidden="true">
														<span class="metric-meter-fill" style="width: {totalPct.toFixed(1)}%"></span>
													</span>
												</div>
											</td>

											<td class="cell-num tabular" data-label="Letzte 7 Tage">
												<div class="metric-cell">
													<span
														class="metric-main"
														class:metric-main--accent={row.last7dViews > 0}
														class:metric-main--zero={row.last7dViews === 0}
													>
														{numberFmt.format(row.last7dViews)}
													</span>
													<span class="metric-meter" aria-hidden="true">
														<span
															class="metric-meter-fill metric-meter-fill--week"
															style="width: {weekPct.toFixed(1)}%"
														></span>
													</span>
												</div>
											</td>

											<td class="cell-trend tabular" data-label="Trend (7T)">
												<span class="trend-badge trend-badge--{trend.tone}" title={trend.title}>
													{trend.text}
												</span>
											</td>

											{#if showRangeColumn}
												<td class="cell-num tabular" data-label={ANALYTICS_RANGE_SPECS[dashboard.range].shortLabel}>
													<div class="metric-cell">
														<span
															class="metric-sub-num"
															class:metric-main--zero={row.rangeViews === 0}
														>
															{numberFmt.format(row.rangeViews)}
														</span>
														{#if row.rangeViews > 0}
															<span class="metric-share">{row.sharePct.toFixed(1).replace('.', ',')} %</span>
														{/if}
													</div>
												</td>
											{/if}

											<td class="cell-date tabular" data-label="Veröffentlicht">
												{row.publishedAt ? formatGermanDate(row.publishedAt) : '—'}
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				{:else if filteredPages.length === 0}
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

			<!-- Balanced 2-Column Editorial Breakdown Grid -->
			<div class="an-grid an-grid--breakdown">
				<div class="an-col-main">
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
				</div>

				<div class="an-col-side">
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

	/* Article Performance Panel & Sortable Table */
	.panel--articles {
		gap: var(--space-4);
	}

	.panel-title-block {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.view-tabs {
		display: inline-flex;
		align-items: center;
		gap: var(--space-4);
		border-bottom: 1px solid var(--line-hairline);
		width: fit-content;
	}

	.view-tab {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 0 0 7px;
		border: 0;
		background: transparent;
		font-size: 14px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
		transition: color 140ms var(--ease);
	}

	.view-tab:hover {
		color: var(--ink-primary);
	}

	.view-tab--active {
		color: var(--ink-primary);
		font-weight: 600;
	}

	.view-tab--active::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: -1px;
		height: 2px;
		background-color: var(--accent);
	}

	.view-tab-count {
		font-size: 11.5px;
		font-weight: 500;
		padding: 0 6px;
		height: 18px;
		display: inline-flex;
		align-items: center;
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		border: 1px solid var(--line-hairline);
		color: var(--ink-muted);
	}

	.view-tab--active .view-tab-count {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.panel-sub strong {
		color: var(--ink-primary);
		font-weight: 600;
	}

	.inline-delta {
		font-weight: 600;
		margin-left: 3px;
	}

	.delta--new {
		color: var(--accent);
	}

	.table-filters-right {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
	}

	.article-table-wrap {
		width: 100%;
		overflow-x: auto;
		border-top: 1px solid var(--line-hairline);
	}

	.article-table {
		width: 100%;
		border-collapse: collapse;
		table-layout: auto;
	}

	.article-table thead th {
		padding: 9px 10px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 11.5px;
		font-weight: 600;
		color: var(--ink-secondary);
		text-align: left;
		white-space: nowrap;
	}

	.article-table thead th.col-num,
	.article-table thead th.col-trend,
	.article-table thead th.col-date {
		text-align: right;
	}

	.article-table thead th.col-num {
		width: 124px;
	}

	.article-table thead th.col-trend {
		width: 96px;
	}

	.article-table thead th.col-date {
		width: 116px;
	}

	.sort-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 0;
		border: 0;
		background: transparent;
		font: inherit;
		color: inherit;
		cursor: pointer;
		transition: color 120ms var(--ease);
	}

	.sort-btn--num {
		justify-content: flex-end;
		margin-left: auto;
	}

	.sort-btn:hover {
		color: var(--ink-primary);
	}

	.sort-btn--active {
		color: var(--accent);
	}

	.sort-dir {
		font-size: 11px;
		line-height: 1;
	}

	.art-row {
		border-bottom: 1px solid var(--line-hairline);
		transition: background-color 120ms var(--ease);
	}

	.art-row:last-child {
		border-bottom: 0;
	}

	.art-row:hover {
		background-color: var(--bg-subtle);
	}

	.art-row--quiet .page-gutter {
		color: var(--ink-muted);
	}

	.art-row td {
		padding: 11px 10px;
		vertical-align: middle;
	}

	.cell-article {
		min-width: 280px;
		max-width: 560px;
	}

	.art-identity {
		display: grid;
		grid-template-columns: 38px minmax(0, 1fr);
		align-items: start;
		gap: var(--space-2);
	}

	.art-identity .page-gutter {
		padding-top: 2px;
	}

	.cell-num,
	.cell-trend,
	.cell-date {
		text-align: right;
		white-space: nowrap;
	}

	.metric-cell {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 4px;
	}

	.metric-main {
		font-size: 14px;
		font-weight: 600;
		color: var(--ink-primary);
		line-height: 1.2;
	}

	.metric-main--accent {
		color: var(--accent);
	}

	.metric-main--zero {
		color: var(--ink-muted);
		font-weight: 500;
	}

	.metric-sub-num {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-secondary);
		line-height: 1.2;
	}

	.metric-share {
		font-size: 11px;
		color: var(--ink-muted);
		line-height: 1.1;
	}

	.metric-meter {
		width: 72px;
		height: 3px;
		border-radius: 1px;
		background-color: var(--bg-raised);
		overflow: hidden;
		display: block;
	}

	.metric-meter-fill {
		display: block;
		height: 100%;
		margin-left: auto;
		background-color: var(--ink-secondary);
		opacity: 0.55;
		transition: width 200ms var(--ease);
	}

	.metric-meter-fill--week {
		background-color: var(--accent);
		opacity: 0.85;
	}

	.trend-badge {
		display: inline-flex;
		align-items: center;
		justify-content: flex-end;
		font-size: 12px;
		font-weight: 600;
	}

	.trend-badge--up {
		color: var(--status-live);
	}

	.trend-badge--down {
		color: var(--status-danger);
	}

	.trend-badge--flat {
		color: var(--ink-muted);
		font-weight: 500;
	}

	.trend-badge--new {
		padding: 1px 6px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
		font-size: 11px;
	}

	.cell-date {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.an-grid--breakdown {
		grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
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
		.an-grid,
		.an-grid--breakdown {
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
		.article-table thead th.col-date,
		.article-table tbody td.cell-date {
			display: none;
		}
	}

	@media (max-width: 720px) {
		.article-table-wrap {
			overflow-x: visible;
		}
		.article-table,
		.article-table tbody {
			display: block;
		}
		.article-table thead {
			display: none;
		}
		.art-row {
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: 8px;
			padding: 12px 0;
		}
		.art-row td {
			padding: 0;
			display: flex;
			flex-direction: column;
			align-items: flex-start;
		}
		.art-row td.cell-article {
			grid-column: 1 / -1;
			min-width: 0;
			max-width: none;
		}
		.art-row td.cell-num,
		.art-row td.cell-trend {
			text-align: left;
		}
		.art-row td.cell-num::before,
		.art-row td.cell-trend::before {
			content: attr(data-label);
			font-size: 11px;
			font-weight: 500;
			color: var(--ink-muted);
			margin-bottom: 2px;
		}
		.metric-cell {
			align-items: flex-start;
		}
		.metric-meter {
			display: none;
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
		.table-filters-right {
			width: 100%;
		}
		.page-row-inner {
			grid-template-columns: 32px minmax(0, 1fr) auto;
			gap: var(--space-2);
		}
	}
</style>
