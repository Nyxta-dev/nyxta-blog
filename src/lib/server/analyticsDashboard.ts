import {
	CONTENT_TYPES,
	SECTION_CONFIGS,
	contentUrlForItem,
	normalizeContentType,
	type ContentType
} from '#lib/contentModel';
import {
	ANALYTICS_RANGES,
	ANALYTICS_RANGE_SPECS,
	type AnalyticsDashboardPayload,
	type AnalyticsRange,
	type AnalyticsRangeSpec,
	type AnalyticsSummary,
	type ArticlePerformanceRow,
	type ArticleStatsSummary,
	type ArticleTotalsSummary,
	type CmsArticleStatsPayload,
	type EnrichedPageRow,
	type MetricDelta,
	type MetricRow,
	type PublicDashboardSetupStatus,
	type SectionAggregateRow,
	type TimeSeriesPoint,
	type TopicAggregateRow
} from '#lib/analyticsTypes';
import type { Post } from '#lib/server/db';
import { getUmamiConfig, type UmamiConfig } from './analytics';

export {
	ANALYTICS_RANGES,
	ANALYTICS_RANGE_SPECS,
	type AnalyticsDashboardPayload,
	type AnalyticsRange,
	type AnalyticsRangeSpec,
	type AnalyticsSummary,
	type ArticlePerformanceRow,
	type ArticleStatsSummary,
	type ArticleTotalsSummary,
	type CmsArticleStatsPayload,
	type EnrichedPageRow,
	type MetricDelta,
	type MetricRow,
	type PublicDashboardSetupStatus,
	type SectionAggregateRow,
	type TimeSeriesPoint,
	type TopicAggregateRow
};

export function normalizeAnalyticsRange(raw: string | null | undefined): AnalyticsRange {
	if (!raw) return '30d';
	const clean = raw.trim().toLowerCase();
	if ((ANALYTICS_RANGES as readonly string[]).includes(clean)) {
		return clean as AnalyticsRange;
	}
	return '30d';
}

export interface UmamiDashboardConfig {
	trackingConfigured: boolean;
	apiConfigured: boolean;
	authMode: 'token' | 'login' | 'none';
	apiPrefix: string;
	timezone: string;
	dashboardUrl: string | null;
	umami: UmamiConfig | null;
	apiToken: string | null;
	username: string | null;
	password: string | null;
}

interface CachedJwt {
	cacheKey: string;
	token: string;
	expiresAt: number;
}

const JWT_TTL_MS = 12 * 60 * 60 * 1000;
const API_TIMEOUT_MS = 6000;
const SAFE_API_PREFIX_RE = /^\/[a-zA-Z0-9._/-]*$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const PAGE_METRICS_BATCH = 500;
const PAGE_METRICS_MAX_BATCHES = 4;
const ARTICLE_STATS_CACHE_TTL_MS = 60 * 1000;
export const ALL_TIME_METRICS_START_MS = Date.UTC(2020, 0, 1);

let jwtCache: CachedJwt | null = null;

interface CachedArticleMetrics {
	cacheKey: string;
	fetchedAt: string;
	expiresAt: number;
	allTimeMetrics: MetricRow[];
	last7dMetrics: MetricRow[];
	prev7dMetrics: MetricRow[];
}

let articleMetricsCache: CachedArticleMetrics | null = null;

export function clearUmamiAuthCache(): void {
	jwtCache = null;
}

export function clearArticleStatsCache(): void {
	articleMetricsCache = null;
}

function normalizeHttpUrl(raw: string | undefined): string | null {
	const trimmed = (raw || '').trim().replace(/\/+$/, '');
	if (!trimmed) return null;
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
			return trimmed;
		}
	} catch {}
	return null;
}

function normalizeApiPrefix(raw: string | undefined): string {
	const trimmed = (raw || '').trim().replace(/\/+$/, '');
	if (!trimmed) return '/api';
	const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
	if (!SAFE_API_PREFIX_RE.test(withSlash) || withSlash.includes('..')) {
		return '/api';
	}
	return withSlash;
}

function normalizeTimezone(raw: string | undefined): string {
	const candidate = (raw || '').trim() || 'Europe/Berlin';
	try {
		Intl.DateTimeFormat('de-DE', { timeZone: candidate });
		return candidate;
	} catch {
		return 'Europe/Berlin';
	}
}

export function getUmamiDashboardConfig(): UmamiDashboardConfig {
	const umami = getUmamiConfig();
	const apiToken = (process.env.UMAMI_API_TOKEN || '').trim() || null;
	const username = (process.env.UMAMI_USERNAME || '').trim() || null;
	const password = (process.env.UMAMI_PASSWORD || '').trim() || null;

	const authMode: 'token' | 'login' | 'none' = apiToken
		? 'token'
		: username && password
			? 'login'
			: 'none';

	return {
		trackingConfigured: Boolean(umami),
		apiConfigured: Boolean(umami && authMode !== 'none'),
		authMode,
		apiPrefix: normalizeApiPrefix(process.env.UMAMI_API_PREFIX),
		timezone: normalizeTimezone(process.env.UMAMI_TIMEZONE),
		dashboardUrl: normalizeHttpUrl(process.env.UMAMI_DASHBOARD_URL),
		umami,
		apiToken,
		username,
		password
	};
}

export function toPublicDashboardSetup(config: UmamiDashboardConfig): PublicDashboardSetupStatus {
	return {
		trackingConfigured: config.trackingConfigured,
		apiConfigured: config.apiConfigured,
		authMode: config.authMode,
		domains: config.umami?.domains ?? null,
		websiteId: config.umami?.websiteId ?? null,
		timezone: config.timezone,
		dashboardUrl: config.dashboardUrl
	};
}

export function pickAllTimeUnit(spanMs: number): 'hour' | 'day' | 'month' {
	if (spanMs <= 2 * DAY_MS) return 'hour';
	if (spanMs <= 120 * DAY_MS) return 'day';
	return 'month';
}

export function parseUmamiDateRangeStart(raw: unknown): number | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const rec = raw as Record<string, unknown>;
	const candidate = rec.mindate ?? rec.startDate ?? rec.minDate;
	if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
		return candidate;
	}
	if (typeof candidate === 'string' && candidate.trim()) {
		const parsed = Date.parse(candidate.trim());
		if (Number.isFinite(parsed) && parsed > 0) {
			return parsed;
		}
	}
	return null;
}

function earliestPostTimestamp(posts: Post[]): number | null {
	let earliest: number | null = null;
	for (const post of posts) {
		const raw = post.published_at || post.created_at;
		if (!raw) continue;
		const parsed = Date.parse(raw);
		if (!Number.isFinite(parsed) || parsed <= 0) continue;
		if (earliest === null || parsed < earliest) {
			earliest = parsed;
		}
	}
	return earliest;
}

export function computeRangeWindow(
	range: AnalyticsRange,
	nowMs = Date.now(),
	options?: { allTimeStartAt?: number | null }
): { startAt: number; endAt: number; spec: AnalyticsRangeSpec } {
	const baseSpec = ANALYTICS_RANGE_SPECS[range];
	const endAt = nowMs;
	if (range === 'all') {
		const fallbackStart = Math.max(ALL_TIME_METRICS_START_MS, endAt - 365 * DAY_MS);
		const rawStart =
			typeof options?.allTimeStartAt === 'number' && Number.isFinite(options.allTimeStartAt)
				? options.allTimeStartAt
				: fallbackStart;
		const startAt = Math.min(Math.max(ALL_TIME_METRICS_START_MS, rawStart), endAt - DAY_MS);
		const spanMs = Math.max(DAY_MS, endAt - startAt);
		const unit = pickAllTimeUnit(spanMs);
		const bucketCount =
			unit === 'hour'
				? Math.max(2, Math.min(48, Math.ceil(spanMs / (60 * 60 * 1000))))
				: unit === 'day'
					? Math.max(2, Math.min(120, Math.ceil(spanMs / DAY_MS)))
					: Math.max(2, Math.min(36, Math.ceil(spanMs / (30 * DAY_MS))));
		return {
			startAt,
			endAt,
			spec: {
				...baseSpec,
				unit,
				bucketCount,
				durationMs: spanMs
			}
		};
	}

	const startAt = endAt - baseSpec.durationMs;
	return { startAt, endAt, spec: baseSpec };
}

function asFiniteNumber(value: unknown): number | null {
	if (typeof value === 'number' && Number.isFinite(value)) return value;
	if (typeof value === 'string' && value.trim() !== '') {
		const n = Number(value);
		if (Number.isFinite(n)) return n;
	}
	return null;
}

function computeChangePct(value: number, prev: number | null): number | null {
	if (prev === null || !Number.isFinite(prev)) return null;
	if (prev === 0) {
		return value === 0 ? 0 : null;
	}
	return Math.round(((value - prev) / prev) * 1000) / 10;
}

function extractStatPair(
	raw: Record<string, unknown>,
	key: string
): { value: number; prev: number | null } {
	const field = raw[key];
	const comparison =
		raw.comparison && typeof raw.comparison === 'object' && !Array.isArray(raw.comparison)
			? (raw.comparison as Record<string, unknown>)
			: null;

	if (field && typeof field === 'object' && !Array.isArray(field)) {
		const rec = field as Record<string, unknown>;
		const value = Math.max(0, asFiniteNumber(rec.value) ?? 0);
		const prevExplicit = asFiniteNumber(rec.prev);
		if (prevExplicit !== null) {
			return { value, prev: Math.max(0, prevExplicit) };
		}
		const change = asFiniteNumber(rec.change);
		if (change !== null) {
			return { value, prev: Math.max(0, value - change) };
		}
		return { value, prev: null };
	}

	const value = Math.max(0, asFiniteNumber(field) ?? 0);
	const prevComp = comparison ? asFiniteNumber(comparison[key]) : null;
	return {
		value,
		prev: prevComp !== null ? Math.max(0, prevComp) : null
	};
}

export function normalizeUmamiStatsResponse(
	rawStats: unknown,
	rawActive: unknown
): AnalyticsSummary {
	const stats =
		rawStats && typeof rawStats === 'object' && !Array.isArray(rawStats)
			? (rawStats as Record<string, unknown>)
			: {};

	let activeVisitors = 0;
	if (Array.isArray(rawActive) && rawActive.length > 0 && typeof rawActive[0] === 'object' && rawActive[0]) {
		const first = rawActive[0] as Record<string, unknown>;
		activeVisitors = Math.max(0, Math.round(asFiniteNumber(first.visitors ?? first.x) ?? 0));
	} else if (rawActive && typeof rawActive === 'object') {
		const rec = rawActive as Record<string, unknown>;
		activeVisitors = Math.max(0, Math.round(asFiniteNumber(rec.visitors ?? rec.x) ?? 0));
	}

	const pageviews = extractStatPair(stats, 'pageviews');
	const visitors = extractStatPair(stats, 'visitors');
	const visits = extractStatPair(stats, 'visits');
	const bounces = extractStatPair(stats, 'bounces');
	const totaltime = extractStatPair(stats, 'totaltime');

	// Visits fallback for older Umami v2 payloads where only visitors/bounces exist
	const currentVisits = visits.value > 0 ? visits.value : visitors.value;
	const prevVisits =
		visits.prev !== null ? visits.prev : visitors.prev !== null ? visitors.prev : null;

	const bounceRateVal =
		currentVisits > 0
			? Math.min(100, Math.round((Math.min(bounces.value, currentVisits) / currentVisits) * 1000) / 10)
			: 0;
	const bounceRatePrev =
		prevVisits !== null && prevVisits > 0 && bounces.prev !== null
			? Math.min(100, Math.round((Math.min(bounces.prev, prevVisits) / prevVisits) * 1000) / 10)
			: prevVisits === 0
				? 0
				: null;

	const avgDurationVal =
		currentVisits > 0 ? Math.round(totaltime.value / currentVisits) : 0;
	const avgDurationPrev =
		prevVisits !== null && prevVisits > 0 && totaltime.prev !== null
			? Math.round(totaltime.prev / prevVisits)
			: prevVisits === 0
				? 0
				: null;

	return {
		activeVisitors,
		pageviews: {
			value: Math.round(pageviews.value),
			prev: pageviews.prev !== null ? Math.round(pageviews.prev) : null,
			changePct: computeChangePct(pageviews.value, pageviews.prev)
		},
		visitors: {
			value: Math.round(visitors.value),
			prev: visitors.prev !== null ? Math.round(visitors.prev) : null,
			changePct: computeChangePct(visitors.value, visitors.prev)
		},
		visits: {
			value: Math.round(currentVisits),
			prev: prevVisits !== null ? Math.round(prevVisits) : null,
			changePct: computeChangePct(currentVisits, prevVisits)
		},
		bounceRate: {
			value: bounceRateVal,
			prev: bounceRatePrev,
			changePct:
				bounceRatePrev !== null
					? Math.round((bounceRateVal - bounceRatePrev) * 10) / 10
					: null
		},
		avgDurationSec: {
			value: avgDurationVal,
			prev: avgDurationPrev,
			changePct: computeChangePct(avgDurationVal, avgDurationPrev)
		}
	};
}

function normalizeTimestampBucket(rawX: string): string {
	const trimmed = rawX.trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
		return `${trimmed}T00:00:00.000Z`;
	}
	if (/^\d{4}-\d{2}$/.test(trimmed)) {
		return `${trimmed}-01T00:00:00.000Z`;
	}
	const parsed = new Date(trimmed.includes(' ') && !trimmed.includes('T') ? trimmed.replace(' ', 'T') + 'Z' : trimmed);
	if (!Number.isNaN(parsed.getTime())) {
		return parsed.toISOString();
	}
	return trimmed;
}

export function normalizeUmamiSeriesResponse(raw: unknown): TimeSeriesPoint[] {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
	const rec = raw as Record<string, unknown>;
	const rawPv = Array.isArray(rec.pageviews) ? rec.pageviews : [];
	const rawSess = Array.isArray(rec.sessions) ? rec.sessions : [];

	const byKey = new Map<string, { timestamp: string; pageviews: number; sessions: number }>();

	for (const item of rawPv) {
		if (!item || typeof item !== 'object') continue;
		const row = item as Record<string, unknown>;
		if (typeof row.x !== 'string') continue;
		const ts = normalizeTimestampBucket(row.x);
		const y = Math.max(0, Math.round(asFiniteNumber(row.y) ?? 0));
		const existing = byKey.get(ts);
		if (existing) existing.pageviews = y;
		else byKey.set(ts, { timestamp: ts, pageviews: y, sessions: 0 });
	}

	for (const item of rawSess) {
		if (!item || typeof item !== 'object') continue;
		const row = item as Record<string, unknown>;
		if (typeof row.x !== 'string') continue;
		const ts = normalizeTimestampBucket(row.x);
		const y = Math.max(0, Math.round(asFiniteNumber(row.y) ?? 0));
		const existing = byKey.get(ts);
		if (existing) existing.sessions = y;
		else byKey.set(ts, { timestamp: ts, pageviews: 0, sessions: y });
	}

	return [...byKey.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export function normalizeUmamiMetricsResponse(
	raw: unknown,
	options?: { emptyLabel?: string; limit?: number }
): MetricRow[] {
	if (!Array.isArray(raw)) return [];
	const emptyLabel = options?.emptyLabel ?? '(Direkt / unbekannt)';
	const limit = options?.limit ?? 20;

	const cleaned: Array<{ label: string; value: number }> = [];
	for (const item of raw) {
		if (!item || typeof item !== 'object') continue;
		const rec = item as Record<string, unknown>;
		const rawLabel = typeof rec.x === 'string' ? rec.x.trim() : '';
		const value = Math.max(0, Math.round(asFiniteNumber(rec.y) ?? 0));
		if (value <= 0) continue;
		cleaned.push({ label: rawLabel || emptyLabel, value });
	}

	cleaned.sort((a, b) => b.value - a.value);
	const total = cleaned.reduce((sum, item) => sum + item.value, 0);

	return cleaned.slice(0, limit).map((item) => ({
		label: item.label,
		value: item.value,
		sharePct: total > 0 ? Math.round((item.value / total) * 1000) / 10 : 0
	}));
}

const STATIC_SITE_PATHS: Record<string, string> = {
	'/': 'Startseite',
	'/posts': 'Übersicht: Beiträge',
	'/use-cases': 'Übersicht: Use Cases',
	'/regeln': 'Übersicht: Regeln',
	'/vorlagen': 'Übersicht: Vorlagen',
	'/leitfaden': 'Übersicht: Leitfäden',
	'/glossar': 'Übersicht: Glossar',
	'/suche': 'Bibliothekssuche',
	'/about': 'Über nyxta.dev',
	'/kontakt': 'Kontakt',
	'/impressum': 'Impressum',
	'/datenschutz': 'Datenschutz',
	'/partnerhinweise': 'Partnerhinweise'
};

const SECTION_PATH_TO_TYPE: Record<string, ContentType> = {
	'/posts': 'beitrag',
	'/use-cases': 'use-case',
	'/regeln': 'regel',
	'/vorlagen': 'vorlage',
	'/leitfaden': 'leitfaden',
	'/glossar': 'glossar'
};

function normalizeTrackedPath(rawPath: string): string {
	const stripped = rawPath.split('?')[0]?.split('#')[0]?.trim() || '/';
	let decoded = stripped;
	if (stripped.includes('%')) {
		try {
			decoded = decodeURIComponent(stripped);
		} catch {
			decoded = stripped;
		}
	}
	const withSlash = decoded.startsWith('/') ? decoded : `/${decoded}`;
	if (withSlash.length > 1 && withSlash.endsWith('/')) {
		return withSlash.slice(0, -1);
	}
	return withSlash;
}

function isExcludedTrackedPath(cleanPath: string): boolean {
	return (
		cleanPath === '/cms' ||
		cleanPath.startsWith('/cms/') ||
		cleanPath.startsWith('/api/') ||
		cleanPath.startsWith('/stats/')
	);
}

function buildPostPathLookups(posts: Post[]): {
	byCanonicalUrl: Map<string, Post>;
	bySlug: Map<string, Post>;
} {
	const byCanonicalUrl = new Map<string, Post>();
	const bySlug = new Map<string, Post>();

	for (const post of posts) {
		const canonical = normalizeTrackedPath(contentUrlForItem(post));
		byCanonicalUrl.set(canonical, post);
		bySlug.set(post.slug, post);
	}

	return { byCanonicalUrl, bySlug };
}

function matchPostForTrackedPath(
	cleanPath: string,
	lookups: { byCanonicalUrl: Map<string, Post>; bySlug: Map<string, Post> }
): Post | null {
	const exact = lookups.byCanonicalUrl.get(cleanPath);
	if (exact) return exact;

	// Support legacy `/posts/<slug>` links for non-beitrag types
	if (cleanPath.startsWith('/posts/')) {
		const slug = cleanPath.slice('/posts/'.length);
		if (slug && !slug.includes('/')) {
			return lookups.bySlug.get(slug) ?? null;
		}
	}

	return null;
}

export function aggregateViewsByPostId(
	rawPageMetrics: MetricRow[],
	posts: Post[]
): Map<number, number> {
	const lookups = buildPostPathLookups(posts);
	const viewsByPostId = new Map<number, number>();

	for (const row of rawPageMetrics) {
		const clean = normalizeTrackedPath(row.label);
		if (isExcludedTrackedPath(clean)) continue;
		const matched = matchPostForTrackedPath(clean, lookups);
		if (!matched) continue;
		viewsByPostId.set(matched.id, (viewsByPostId.get(matched.id) ?? 0) + row.value);
	}

	return viewsByPostId;
}

export function buildArticlePerformanceRows(options: {
	posts: Post[];
	allTimeMetrics: MetricRow[];
	last7dMetrics: MetricRow[];
	prev7dMetrics: MetricRow[];
	rangeMetrics: MetricRow[];
	range: AnalyticsRange;
}): {
	articles: ArticlePerformanceRow[];
	articleTotals: ArticleTotalsSummary;
} {
	const allTimeByPost = aggregateViewsByPostId(options.allTimeMetrics, options.posts);
	const last7dByPost = aggregateViewsByPostId(options.last7dMetrics, options.posts);
	const prev7dByPost = aggregateViewsByPostId(options.prev7dMetrics, options.posts);
	const rangeByPost =
		options.range === 'all'
			? allTimeByPost
			: options.range === '7d'
				? last7dByPost
				: aggregateViewsByPostId(options.rangeMetrics, options.posts);

	const publishedPosts = options.posts.filter((p) => p.status === 'published');

	const prelim = publishedPosts.map((post) => {
		const type = normalizeContentType(post.type);
		const last7dViews = last7dByPost.get(post.id) ?? 0;
		const prev7dViews = prev7dByPost.get(post.id) ?? 0;
		const rawRangeViews = rangeByPost.get(post.id) ?? 0;
		const rawTotalViews = allTimeByPost.get(post.id) ?? 0;
		const totalViews = Math.max(rawTotalViews, last7dViews, rawRangeViews);
		const rangeViews = options.range === 'all' ? totalViews : rawRangeViews;

		return {
			postId: post.id,
			slug: post.slug,
			issueNumber: post.issue_number ?? null,
			title: post.title,
			sectionKey: type,
			sectionLabel: SECTION_CONFIGS[type].singular,
			topic: post.topic || null,
			status: post.status,
			publishedAt: post.published_at ?? null,
			publicUrl: contentUrlForItem(post),
			editUrl: `/cms?id=${post.id}`,
			totalViews,
			last7dViews,
			prev7dViews,
			weekTrendPct: computeChangePct(last7dViews, prev7dViews),
			rangeViews
		};
	});

	const shareDenominator = prelim.reduce(
		(sum, row) => sum + (options.range === 'all' ? row.totalViews : row.rangeViews),
		0
	);

	const articles: ArticlePerformanceRow[] = prelim
		.map((row) => {
			const numerator = options.range === 'all' ? row.totalViews : row.rangeViews;
			return {
				...row,
				sharePct:
					shareDenominator > 0 ? Math.round((numerator / shareDenominator) * 1000) / 10 : 0
			};
		})
		.sort((a, b) => {
			if (b.totalViews !== a.totalViews) return b.totalViews - a.totalViews;
			if (b.last7dViews !== a.last7dViews) return b.last7dViews - a.last7dViews;
			const dateA = a.publishedAt ?? '';
			const dateB = b.publishedAt ?? '';
			if (dateB !== dateA) return dateB.localeCompare(dateA);
			return a.title.localeCompare(b.title, 'de');
		});

	const totalViewsAllTime = articles.reduce((sum, r) => sum + r.totalViews, 0);
	const totalViewsLast7d = articles.reduce((sum, r) => sum + r.last7dViews, 0);
	const totalViewsPrev7d = articles.reduce((sum, r) => sum + r.prev7dViews, 0);

	return {
		articles,
		articleTotals: {
			publishedCount: articles.length,
			withViewsAllTime: articles.filter((r) => r.totalViews > 0).length,
			withViewsLast7d: articles.filter((r) => r.last7dViews > 0).length,
			totalViewsAllTime,
			totalViewsLast7d,
			totalViewsPrev7d,
			weekTrendPct: computeChangePct(totalViewsLast7d, totalViewsPrev7d)
		}
	};
}

export function buildCmsArticleStatsMap(options: {
	posts: Post[];
	allTimeMetrics: MetricRow[];
	last7dMetrics: MetricRow[];
	prev7dMetrics: MetricRow[];
}): Record<number, ArticleStatsSummary> {
	const allTimeByPost = aggregateViewsByPostId(options.allTimeMetrics, options.posts);
	const last7dByPost = aggregateViewsByPostId(options.last7dMetrics, options.posts);
	const prev7dByPost = aggregateViewsByPostId(options.prev7dMetrics, options.posts);

	const out: Record<number, ArticleStatsSummary> = {};
	for (const post of options.posts) {
		const last7dViews = last7dByPost.get(post.id) ?? 0;
		const prev7dViews = prev7dByPost.get(post.id) ?? 0;
		const totalViews = Math.max(allTimeByPost.get(post.id) ?? 0, last7dViews);
		if (post.status === 'published' || totalViews > 0) {
			out[post.id] = {
				postId: post.id,
				totalViews,
				last7dViews,
				prev7dViews,
				weekTrendPct: computeChangePct(last7dViews, prev7dViews)
			};
		}
	}
	return out;
}

export function enrichPagesWithPosts(
	rawPageMetrics: MetricRow[],
	posts: Post[]
): {
	pages: EnrichedPageRow[];
	sections: SectionAggregateRow[];
	topics: TopicAggregateRow[];
} {
	const lookups = buildPostPathLookups(posts);

	// Merge duplicate paths that only differed by trailing slash or query string
	const mergedViews = new Map<string, number>();
	for (const row of rawPageMetrics) {
		const clean = normalizeTrackedPath(row.label);
		if (isExcludedTrackedPath(clean)) {
			continue;
		}
		mergedViews.set(clean, (mergedViews.get(clean) ?? 0) + row.value);
	}

	const sortedEntries = [...mergedViews.entries()].sort((a, b) => b[1] - a[1]);
	const totalViews = sortedEntries.reduce((sum, [, v]) => sum + v, 0);

	const sectionTotals = new Map<ContentType | 'site', { views: number; matchedPages: number }>();
	const topicTotals = new Map<string, { views: number; pages: number }>();

	const pages: EnrichedPageRow[] = sortedEntries.map(([cleanPath, views]) => {
		const matchedPost = matchPostForTrackedPath(cleanPath, lookups);

		let sectionKey: ContentType | 'site' = 'site';
		let sectionLabel = 'Startseite & Meta';
		let title = STATIC_SITE_PATHS[cleanPath] ?? cleanPath;

		if (matchedPost) {
			const type = normalizeContentType(matchedPost.type);
			sectionKey = type;
			sectionLabel = SECTION_CONFIGS[type].singular;
			title = matchedPost.title;
		} else {
			for (const [prefix, type] of Object.entries(SECTION_PATH_TO_TYPE)) {
				if (cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)) {
					sectionKey = type;
					sectionLabel = SECTION_CONFIGS[type].label;
					break;
				}
			}
		}

		const prevSec = sectionTotals.get(sectionKey) ?? { views: 0, matchedPages: 0 };
		prevSec.views += views;
		prevSec.matchedPages += 1;
		sectionTotals.set(sectionKey, prevSec);

		if (matchedPost?.topic) {
			const prevTop = topicTotals.get(matchedPost.topic) ?? { views: 0, pages: 0 };
			prevTop.views += views;
			prevTop.pages += 1;
			topicTotals.set(matchedPost.topic, prevTop);
		}

		return {
			path: cleanPath,
			views,
			sharePct: totalViews > 0 ? Math.round((views / totalViews) * 1000) / 10 : 0,
			sectionKey,
			sectionLabel,
			title,
			postId: matchedPost?.id ?? null,
			issueNumber: matchedPost?.issue_number ?? null,
			topic: matchedPost?.topic ?? null,
			status: matchedPost?.status ?? null,
			publicUrl: matchedPost ? contentUrlForItem(matchedPost) : cleanPath,
			editUrl: matchedPost ? `/cms?id=${matchedPost.id}` : null
		};
	});

	const sections: SectionAggregateRow[] = [];
	const allSectionKeys: Array<ContentType | 'site'> = [...CONTENT_TYPES, 'site'];
	for (const key of allSectionKeys) {
		const agg = sectionTotals.get(key);
		if (!agg || agg.views <= 0) continue;
		sections.push({
			key,
			label: key === 'site' ? 'Startseite & Meta' : SECTION_CONFIGS[key].label,
			views: agg.views,
			sharePct: totalViews > 0 ? Math.round((agg.views / totalViews) * 1000) / 10 : 0,
			matchedPages: agg.matchedPages
		});
	}
	sections.sort((a, b) => b.views - a.views);

	const topicTotalViews = [...topicTotals.values()].reduce((sum, item) => sum + item.views, 0);
	const topics: TopicAggregateRow[] = [...topicTotals.entries()]
		.map(([topic, agg]) => ({
			topic,
			views: agg.views,
			sharePct: topicTotalViews > 0 ? Math.round((agg.views / topicTotalViews) * 1000) / 10 : 0,
			pages: agg.pages
		}))
		.sort((a, b) => b.views - a.views);

	return { pages, sections, topics };
}

async function resolveUmamiBearerToken(
	config: UmamiDashboardConfig,
	fetchImpl: typeof fetch,
	forceRefresh = false
): Promise<{ ok: true; token: string } | { ok: false; message: string }> {
	if (!config.umami) {
		return { ok: false, message: 'Umami ist nicht konfiguriert.' };
	}

	if (config.apiToken) {
		return { ok: true, token: config.apiToken };
	}

	if (!config.username || !config.password) {
		return { ok: false, message: 'Keine Umami-API-Zugangsdaten hinterlegt.' };
	}

	const cacheKey = `${config.umami.internalUrl}|${config.apiPrefix}|${config.username}`;
	const now = Date.now();
	if (!forceRefresh && jwtCache && jwtCache.cacheKey === cacheKey && jwtCache.expiresAt > now) {
		return { ok: true, token: jwtCache.token };
	}

	const loginUrl = `${config.umami.internalUrl}${config.apiPrefix}/auth/login`;
	try {
		const res = await fetchImpl(loginUrl, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json'
			},
			body: JSON.stringify({
				username: config.username,
				password: config.password
			}),
			redirect: 'error',
			signal: AbortSignal.timeout(API_TIMEOUT_MS)
		});

		if (!res.ok) {
			return {
				ok: false,
				message: `Anmeldung an der Umami-API fehlgeschlagen (HTTP ${res.status}).`
			};
		}

		const data = (await res.json()) as Record<string, unknown>;
		const token = typeof data.token === 'string' ? data.token.trim() : '';
		if (!token) {
			return {
				ok: false,
				message: 'Umami-Login lieferte kein gültiges Token zurück.'
			};
		}

		jwtCache = {
			cacheKey,
			token,
			expiresAt: now + JWT_TTL_MS
		};
		return { ok: true, token };
	} catch {
		return {
			ok: false,
			message: 'Die Umami-Instanz ist intern derzeit nicht erreichbar.'
		};
	}
}

async function umamiGetJson(
	config: UmamiDashboardConfig,
	token: string,
	endpointPath: string,
	params: Record<string, string | number>,
	fetchImpl: typeof fetch
): Promise<{ ok: true; status: number; data: unknown } | { ok: false; status: number }> {
	if (!config.umami) return { ok: false, status: 500 };

	const url = new URL(`${config.umami.internalUrl}${config.apiPrefix}${endpointPath}`);
	for (const [k, v] of Object.entries(params)) {
		url.searchParams.set(k, String(v));
	}

	try {
		const res = await fetchImpl(url.toString(), {
			method: 'GET',
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: 'application/json'
			},
			redirect: 'error',
			signal: AbortSignal.timeout(API_TIMEOUT_MS)
		});

		if (!res.ok) {
			return { ok: false, status: res.status };
		}

		const data: unknown = await res.json();
		return { ok: true, status: res.status, data };
	} catch {
		return { ok: false, status: 502 };
	}
}

function emptyArticleTotals(posts: Post[]): ArticleTotalsSummary {
	const publishedCount = posts.filter((p) => p.status === 'published').length;
	return {
		publishedCount,
		withViewsAllTime: 0,
		withViewsLast7d: 0,
		totalViewsAllTime: 0,
		totalViewsLast7d: 0,
		totalViewsPrev7d: 0,
		weekTrendPct: null
	};
}

async function fetchUmamiPageMetrics(
	config: UmamiDashboardConfig,
	token: string,
	websiteId: string,
	windowParams: { startAt: number; endAt: number; timezone: string },
	fetchImpl: typeof fetch
): Promise<{ ok: true; rows: MetricRow[] } | { ok: false; status: number }> {
	const loadForType = async (
		metricType: 'path' | 'url'
	): Promise<{ ok: true; raw: unknown[] } | { ok: false; status: number }> => {
		const collected: unknown[] = [];
		for (let batch = 0; batch < PAGE_METRICS_MAX_BATCHES; batch++) {
			const res = await umamiGetJson(
				config,
				token,
				`/websites/${websiteId}/metrics`,
				{
					...windowParams,
					type: metricType,
					limit: PAGE_METRICS_BATCH,
					...(batch > 0 ? { offset: batch * PAGE_METRICS_BATCH } : {})
				},
				fetchImpl
			);
			if (!res.ok) {
				if (batch === 0) return { ok: false, status: res.status };
				break;
			}
			const rows = Array.isArray(res.data) ? res.data : [];
			collected.push(...rows);
			if (rows.length < PAGE_METRICS_BATCH) break;
		}
		return { ok: true, raw: collected };
	};

	const pathRes = await loadForType('path');
	if (pathRes.ok && pathRes.raw.length > 0) {
		return {
			ok: true,
			rows: normalizeUmamiMetricsResponse(pathRes.raw, {
				emptyLabel: '/',
				limit: PAGE_METRICS_BATCH * PAGE_METRICS_MAX_BATCHES
			})
		};
	}

	// Older Umami v2 uses `type=url` instead of `type=path`
	const urlRes = await loadForType('url');
	if (urlRes.ok) {
		return {
			ok: true,
			rows: normalizeUmamiMetricsResponse(urlRes.raw, {
				emptyLabel: '/',
				limit: PAGE_METRICS_BATCH * PAGE_METRICS_MAX_BATCHES
			})
		};
	}

	if (pathRes.ok) {
		return { ok: true, rows: [] };
	}

	return { ok: false, status: pathRes.status };
}

export function buildDemoAnalyticsDashboard(
	range: AnalyticsRange,
	posts: Post[],
	setup: PublicDashboardSetupStatus,
	nowMs = Date.now()
): AnalyticsDashboardPayload {
	const earliest = earliestPostTimestamp(posts);
	const { startAt, endAt, spec } = computeRangeWindow(range, nowMs, {
		allTimeStartAt: earliest ? Math.min(earliest, nowMs - 180 * DAY_MS) : nowMs - 365 * DAY_MS
	});
	const count = spec.bucketCount;
	const scale =
		range === '24h'
			? 0.14
			: range === '7d'
				? 0.42
				: range === '30d'
					? 1
					: range === '90d'
						? 2.6
						: range === '12m'
							? 9.4
							: 14.2;

	const series: TimeSeriesPoint[] = [];
	const stepMs = spec.durationMs / count;
	let totalPv = 0;
	let totalSessions = 0;

	for (let i = 0; i < count; i++) {
		const ts = new Date(startAt + stepMs * (i + 1));
		const wave = Math.sin((i + 1) * 0.65) * 0.28 + Math.cos((i + 2) * 0.27) * 0.18 + 1;
		const basePv = range === '24h' ? 28 : spec.unit === 'month' ? 2150 : 145;
		const pv = Math.max(4, Math.round(basePv * wave * (1 + i / (count * 3))));
		const sess = Math.max(2, Math.round(pv * 0.62));
		totalPv += pv;
		totalSessions += sess;
		series.push({
			timestamp: ts.toISOString(),
			pageviews: pv,
			sessions: sess
		});
	}

	const visitorsVal = Math.round(totalSessions * 0.84);
	const prevPv = range === 'all' ? null : Math.round(totalPv * 0.88);
	const prevVisitors = range === 'all' ? null : Math.round(visitorsVal * 0.91);
	const prevVisits = range === 'all' ? null : Math.round(totalSessions * 0.9);

	const published = posts.filter((p) => p.status === 'published');
	const candidatePosts = published.length > 0 ? published : posts;
	const rawPages: MetricRow[] = [];
	const demoAllTimeMetrics: MetricRow[] = [];
	const demoLast7dMetrics: MetricRow[] = [];
	const demoPrev7dMetrics: MetricRow[] = [];

	const baseWeights = [0.24, 0.17, 0.13, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03, 0.025];
	const homeViews = Math.max(12, Math.round(totalPv * 0.13));
	rawPages.push({ label: '/', value: homeViews, sharePct: 0 });

	candidatePosts.forEach((post, idx) => {
		// Keep the very last item at 0 views when there are >= 5 posts so the UI exercises 0-view rows
		const isZeroDemo = candidatePosts.length >= 5 && idx === candidatePosts.length - 1;
		const weight = baseWeights[idx] ?? Math.max(0.008, 0.02 / Math.max(1, idx - baseWeights.length + 2));
		const allTimeViews = isZeroDemo ? 0 : Math.max(18, Math.round(4800 * weight));
		const weekFactor = idx % 4 === 0 ? 1.28 : idx % 4 === 1 ? 0.84 : idx % 4 === 2 ? 1.05 : 0;
		const last7dViews = isZeroDemo
			? 0
			: Math.min(allTimeViews, Math.max(0, Math.round(allTimeViews * 0.16 * (idx % 5 === 4 ? 0 : 1))));
		const prev7dViews = isZeroDemo
			? 0
			: weekFactor === 0
				? 0
				: Math.max(0, Math.round(last7dViews / weekFactor));
		const rangeViews = isZeroDemo
			? 0
			: range === 'all'
				? allTimeViews
				: range === '7d'
					? last7dViews
					: Math.max(2, Math.round(totalPv * weight));

		const path = contentUrlForItem(post);
		if (rangeViews > 0) {
			rawPages.push({ label: path, value: rangeViews, sharePct: 0 });
		}
		if (allTimeViews > 0) {
			demoAllTimeMetrics.push({ label: path, value: allTimeViews, sharePct: 0 });
		}
		if (last7dViews > 0) {
			demoLast7dMetrics.push({ label: path, value: last7dViews, sharePct: 0 });
		}
		if (prev7dViews > 0) {
			demoPrev7dMetrics.push({ label: path, value: prev7dViews, sharePct: 0 });
		}
	});

	if (rawPages.length < 4) {
		rawPages.push(
			{ label: '/posts', value: Math.round(totalPv * 0.11), sharePct: 0 },
			{ label: '/suche', value: Math.round(totalPv * 0.07), sharePct: 0 },
			{ label: '/glossar', value: Math.round(totalPv * 0.06), sharePct: 0 }
		);
	}

	const { pages, sections, topics } = enrichPagesWithPosts(rawPages, posts);
	const { articles, articleTotals } = buildArticlePerformanceRows({
		posts,
		allTimeMetrics: demoAllTimeMetrics,
		last7dMetrics: demoLast7dMetrics,
		prev7dMetrics: demoPrev7dMetrics,
		rangeMetrics: rawPages,
		range
	});

	const mkRows = (items: Array<[string, number]>): MetricRow[] => {
		const scaled = items.map(([label, base]) => ({
			label,
			value: Math.max(1, Math.round(base * scale))
		}));
		const sum = scaled.reduce((acc, item) => acc + item.value, 0);
		return scaled.map((item) => ({
			...item,
			sharePct: sum > 0 ? Math.round((item.value / sum) * 1000) / 10 : 0
		}));
	};

	return {
		status: 'ready',
		demo: true,
		range,
		rangeLabel: spec.label,
		unit: spec.unit,
		startAt,
		endAt,
		fetchedAt: new Date(nowMs).toISOString(),
		setup,
		errorMessage: null,
		summary: {
			activeVisitors: 4,
			pageviews: {
				value: totalPv,
				prev: prevPv,
				changePct: computeChangePct(totalPv, prevPv)
			},
			visitors: {
				value: visitorsVal,
				prev: prevVisitors,
				changePct: computeChangePct(visitorsVal, prevVisitors)
			},
			visits: {
				value: totalSessions,
				prev: prevVisits,
				changePct: computeChangePct(totalSessions, prevVisits)
			},
			bounceRate: {
				value: 38.4,
				prev: range === 'all' ? null : 41.2,
				changePct: range === 'all' ? null : -2.8
			},
			avgDurationSec: {
				value: 214,
				prev: range === 'all' ? null : 196,
				changePct: range === 'all' ? null : computeChangePct(214, 196)
			}
		},
		series,
		articles,
		articleTotals,
		pages,
		sections,
		topics,
		referrers: mkRows([
			['Direkt / Lesezeichen', 680],
			['duckduckgo.com', 410],
			['github.com', 285],
			['google.de', 230],
			['news.ycombinator.com', 145],
			['linkedin.com', 82]
		]),
		browsers: mkRows([
			['Firefox', 820],
			['Chrome', 640],
			['Safari', 265],
			['Edge', 105],
			['Brave', 64]
		]),
		os: mkRows([
			['Linux', 710],
			['macOS', 560],
			['Windows 11', 420],
			['iOS', 145],
			['Android', 95]
		]),
		devices: mkRows([
			['Desktop', 1540],
			['Mobil', 295],
			['Tablet', 48]
		]),
		countries: mkRows([
			['DE', 1120],
			['AT', 215],
			['CH', 190],
			['NL', 98],
			['US', 86],
			['FR', 54]
		])
	};
}

export async function fetchAnalyticsDashboard(options: {
	range: AnalyticsRange;
	posts: Post[];
	demo?: boolean;
	nowMs?: number;
	fetchImpl?: typeof fetch;
}): Promise<AnalyticsDashboardPayload> {
	const config = getUmamiDashboardConfig();
	const setup = toPublicDashboardSetup(config);
	const nowMs = options.nowMs ?? Date.now();
	let { startAt, endAt, spec } = computeRangeWindow(options.range, nowMs, {
		allTimeStartAt: earliestPostTimestamp(options.posts)
	});

	if (options.demo) {
		return buildDemoAnalyticsDashboard(options.range, options.posts, setup, nowMs);
	}

	const emptyShell = (
		status: AnalyticsDashboardPayload['status'],
		errorMessage: string | null = null
	): AnalyticsDashboardPayload => ({
		status,
		demo: false,
		range: options.range,
		rangeLabel: spec.label,
		unit: spec.unit,
		startAt,
		endAt,
		fetchedAt: new Date(nowMs).toISOString(),
		setup,
		errorMessage,
		summary: null,
		series: [],
		articles: [],
		articleTotals: emptyArticleTotals(options.posts),
		pages: [],
		sections: [],
		topics: [],
		referrers: [],
		browsers: [],
		os: [],
		devices: [],
		countries: []
	});

	if (!config.trackingConfigured || !config.umami) {
		return emptyShell('not_configured');
	}

	if (!config.apiConfigured) {
		return emptyShell('missing_credentials');
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	let auth = await resolveUmamiBearerToken(config, fetchImpl, false);
	if (!auth.ok) {
		return emptyShell('error', auth.message);
	}

	const websiteId = config.umami.websiteId;

	// For all-time range, resolve the actual earliest recorded timestamp from Umami
	if (options.range === 'all') {
		let dateRangeRes = await umamiGetJson(
			config,
			auth.token,
			`/websites/${websiteId}/daterange`,
			{},
			fetchImpl
		);
		if (!dateRangeRes.ok && dateRangeRes.status === 401 && config.authMode === 'login') {
			clearUmamiAuthCache();
			auth = await resolveUmamiBearerToken(config, fetchImpl, true);
			if (!auth.ok) {
				return emptyShell('error', auth.message);
			}
			dateRangeRes = await umamiGetJson(
				config,
				auth.token,
				`/websites/${websiteId}/daterange`,
				{},
				fetchImpl
			);
		}
		const umamiStart = dateRangeRes.ok ? parseUmamiDateRangeStart(dateRangeRes.data) : null;
		const resolved = computeRangeWindow('all', nowMs, {
			allTimeStartAt: umamiStart ?? earliestPostTimestamp(options.posts)
		});
		startAt = resolved.startAt;
		endAt = resolved.endAt;
		spec = resolved.spec;
	}

	const baseParams = {
		startAt,
		endAt,
		timezone: config.timezone
	};

	const statsParams: Record<string, string | number> =
		options.range === 'all' ? baseParams : { ...baseParams, compare: 'prev' };

	let statsRes = await umamiGetJson(
		config,
		auth.token,
		`/websites/${websiteId}/stats`,
		statsParams,
		fetchImpl
	);

	// Retry login once if a cached JWT expired on the Umami server
	if (!statsRes.ok && statsRes.status === 401 && config.authMode === 'login') {
		clearUmamiAuthCache();
		auth = await resolveUmamiBearerToken(config, fetchImpl, true);
		if (!auth.ok) {
			return emptyShell('error', auth.message);
		}
		statsRes = await umamiGetJson(
			config,
			auth.token,
			`/websites/${websiteId}/stats`,
			statsParams,
			fetchImpl
		);
	}

	if (!statsRes.ok) {
		const message =
			statsRes.status === 401 || statsRes.status === 403
				? `Umami-API hat den Zugriff abgelehnt (HTTP ${statsRes.status}). Bitte Token oder Zugangsdaten prüfen.`
				: statsRes.status === 404
					? 'Die konfigurierte UMAMI_WEBSITE_ID wurde in Umami nicht gefunden (HTTP 404).'
					: `Umami-API lieferte einen Fehler (HTTP ${statsRes.status}).`;
		return emptyShell('error', message);
	}

	const last7dStartAt = nowMs - WEEK_MS;
	const prev7dStartAt = last7dStartAt - WEEK_MS;
	const needsSeparateRangePages = options.range !== 'all' && options.range !== '7d';

	const [
		activeRes,
		seriesRes,
		allTimePagesRes,
		last7dPagesRes,
		prev7dPagesRes,
		rangePagesRes,
		referrersRes,
		browsersRes,
		osRes,
		devicesRes,
		countriesRes
	] = await Promise.all([
		umamiGetJson(config, auth.token, `/websites/${websiteId}/active`, {}, fetchImpl),
		umamiGetJson(
			config,
			auth.token,
			`/websites/${websiteId}/pageviews`,
			{ ...baseParams, unit: spec.unit },
			fetchImpl
		),
		fetchUmamiPageMetrics(
			config,
			auth.token,
			websiteId,
			{ startAt: ALL_TIME_METRICS_START_MS, endAt: nowMs, timezone: config.timezone },
			fetchImpl
		),
		fetchUmamiPageMetrics(
			config,
			auth.token,
			websiteId,
			{ startAt: last7dStartAt, endAt: nowMs, timezone: config.timezone },
			fetchImpl
		),
		fetchUmamiPageMetrics(
			config,
			auth.token,
			websiteId,
			{ startAt: prev7dStartAt, endAt: last7dStartAt, timezone: config.timezone },
			fetchImpl
		),
		needsSeparateRangePages
			? fetchUmamiPageMetrics(config, auth.token, websiteId, baseParams, fetchImpl)
			: Promise.resolve(null),
		umamiGetJson(
			config,
			auth.token,
			`/websites/${websiteId}/metrics`,
			{ ...baseParams, type: 'referrer', limit: 15 },
			fetchImpl
		),
		umamiGetJson(
			config,
			auth.token,
			`/websites/${websiteId}/metrics`,
			{ ...baseParams, type: 'browser', limit: 10 },
			fetchImpl
		),
		umamiGetJson(
			config,
			auth.token,
			`/websites/${websiteId}/metrics`,
			{ ...baseParams, type: 'os', limit: 10 },
			fetchImpl
		),
		umamiGetJson(
			config,
			auth.token,
			`/websites/${websiteId}/metrics`,
			{ ...baseParams, type: 'device', limit: 10 },
			fetchImpl
		),
		umamiGetJson(
			config,
			auth.token,
			`/websites/${websiteId}/metrics`,
			{ ...baseParams, type: 'country', limit: 12 },
			fetchImpl
		)
	]);

	const allTimeMetrics = allTimePagesRes.ok ? allTimePagesRes.rows : [];
	const last7dMetrics = last7dPagesRes.ok ? last7dPagesRes.rows : [];
	const prev7dMetrics = prev7dPagesRes.ok ? prev7dPagesRes.rows : [];
	const rawPages =
		options.range === 'all'
			? allTimeMetrics
			: options.range === '7d'
				? last7dMetrics
				: rangePagesRes?.ok
					? rangePagesRes.rows
					: [];

	const fetchedAt = new Date(nowMs).toISOString();

	// Warm the short-lived CMS article-stats cache when real fetches succeeded
	if (!options.fetchImpl && allTimePagesRes.ok && last7dPagesRes.ok && prev7dPagesRes.ok) {
		articleMetricsCache = {
			cacheKey: `${config.umami.internalUrl}|${config.apiPrefix}|${websiteId}`,
			fetchedAt,
			expiresAt: nowMs + ARTICLE_STATS_CACHE_TTL_MS,
			allTimeMetrics,
			last7dMetrics,
			prev7dMetrics
		};
	}

	const summary = normalizeUmamiStatsResponse(
		statsRes.data,
		activeRes.ok ? activeRes.data : null
	);
	const series = seriesRes.ok ? normalizeUmamiSeriesResponse(seriesRes.data) : [];
	const { pages, sections, topics } = enrichPagesWithPosts(rawPages, options.posts);
	const { articles, articleTotals } = buildArticlePerformanceRows({
		posts: options.posts,
		allTimeMetrics,
		last7dMetrics,
		prev7dMetrics,
		rangeMetrics: rawPages,
		range: options.range
	});

	return {
		status: 'ready',
		demo: false,
		range: options.range,
		rangeLabel: spec.label,
		unit: spec.unit,
		startAt,
		endAt,
		fetchedAt,
		setup,
		errorMessage: null,
		summary,
		series,
		articles,
		articleTotals,
		pages,
		sections,
		topics,
		referrers: referrersRes.ok
			? normalizeUmamiMetricsResponse(referrersRes.data, {
					emptyLabel: 'Direkt / ohne Referrer',
					limit: 12
				})
			: [],
		browsers: browsersRes.ok
			? normalizeUmamiMetricsResponse(browsersRes.data, {
					emptyLabel: 'Unbekannt',
					limit: 8
				})
			: [],
		os: osRes.ok
			? normalizeUmamiMetricsResponse(osRes.data, {
					emptyLabel: 'Unbekannt',
					limit: 8
				})
			: [],
		devices: devicesRes.ok
			? normalizeUmamiMetricsResponse(devicesRes.data, {
					emptyLabel: 'Unbekannt',
					limit: 6
				})
			: [],
		countries: countriesRes.ok
			? normalizeUmamiMetricsResponse(countriesRes.data, {
					emptyLabel: 'Unbekannt',
					limit: 10
				})
			: []
	};
}

export async function fetchCmsArticleStats(options: {
	posts: Post[];
	forceRefresh?: boolean;
	nowMs?: number;
	fetchImpl?: typeof fetch;
}): Promise<CmsArticleStatsPayload> {
	const config = getUmamiDashboardConfig();
	const nowMs = options.nowMs ?? Date.now();
	const fetchedAt = new Date(nowMs).toISOString();

	if (!config.trackingConfigured || !config.umami) {
		return { status: 'not_configured', fetchedAt, errorMessage: null, stats: {} };
	}

	if (!config.apiConfigured) {
		return { status: 'missing_credentials', fetchedAt, errorMessage: null, stats: {} };
	}

	const websiteId = config.umami.websiteId;
	const cacheKey = `${config.umami.internalUrl}|${config.apiPrefix}|${websiteId}`;

	if (
		!options.forceRefresh &&
		!options.fetchImpl &&
		articleMetricsCache &&
		articleMetricsCache.cacheKey === cacheKey &&
		articleMetricsCache.expiresAt > nowMs
	) {
		return {
			status: 'ready',
			fetchedAt: articleMetricsCache.fetchedAt,
			errorMessage: null,
			stats: buildCmsArticleStatsMap({
				posts: options.posts,
				allTimeMetrics: articleMetricsCache.allTimeMetrics,
				last7dMetrics: articleMetricsCache.last7dMetrics,
				prev7dMetrics: articleMetricsCache.prev7dMetrics
			})
		};
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	let auth = await resolveUmamiBearerToken(config, fetchImpl, false);
	if (!auth.ok) {
		return { status: 'error', fetchedAt, errorMessage: auth.message, stats: {} };
	}

	const last7dStartAt = nowMs - WEEK_MS;
	const prev7dStartAt = last7dStartAt - WEEK_MS;

	const fetchAllThree = (token: string) =>
		Promise.all([
			fetchUmamiPageMetrics(
				config,
				token,
				websiteId,
				{ startAt: ALL_TIME_METRICS_START_MS, endAt: nowMs, timezone: config.timezone },
				fetchImpl
			),
			fetchUmamiPageMetrics(
				config,
				token,
				websiteId,
				{ startAt: last7dStartAt, endAt: nowMs, timezone: config.timezone },
				fetchImpl
			),
			fetchUmamiPageMetrics(
				config,
				token,
				websiteId,
				{ startAt: prev7dStartAt, endAt: last7dStartAt, timezone: config.timezone },
				fetchImpl
			)
		]);

	let [allTimeRes, last7dRes, prev7dRes] = await fetchAllThree(auth.token);

	if (
		!allTimeRes.ok &&
		allTimeRes.status === 401 &&
		config.authMode === 'login'
	) {
		clearUmamiAuthCache();
		auth = await resolveUmamiBearerToken(config, fetchImpl, true);
		if (!auth.ok) {
			return { status: 'error', fetchedAt, errorMessage: auth.message, stats: {} };
		}
		[allTimeRes, last7dRes, prev7dRes] = await fetchAllThree(auth.token);
	}

	if (!allTimeRes.ok || !last7dRes.ok) {
		const failedStatus = !allTimeRes.ok ? allTimeRes.status : !last7dRes.ok ? last7dRes.status : 502;
		const message =
			failedStatus === 401 || failedStatus === 403
				? `Umami-API hat den Zugriff abgelehnt (HTTP ${failedStatus}).`
				: `Umami-Statistik konnte nicht geladen werden (HTTP ${failedStatus}).`;
		return { status: 'error', fetchedAt, errorMessage: message, stats: {} };
	}

	const allTimeMetrics = allTimeRes.rows;
	const last7dMetrics = last7dRes.rows;
	const prev7dMetrics = prev7dRes.ok ? prev7dRes.rows : [];

	if (!options.fetchImpl) {
		articleMetricsCache = {
			cacheKey,
			fetchedAt,
			expiresAt: nowMs + ARTICLE_STATS_CACHE_TTL_MS,
			allTimeMetrics,
			last7dMetrics,
			prev7dMetrics
		};
	}

	return {
		status: 'ready',
		fetchedAt,
		errorMessage: null,
		stats: buildCmsArticleStatsMap({
			posts: options.posts,
			allTimeMetrics,
			last7dMetrics,
			prev7dMetrics
		})
	};
}
