import type { ContentStatus, ContentType } from '#lib/contentModel';

export const ANALYTICS_RANGES = ['24h', '7d', '30d', '90d', '12m', 'all'] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

export interface AnalyticsRangeSpec {
	id: AnalyticsRange;
	label: string;
	shortLabel: string;
	unit: 'hour' | 'day' | 'month';
	bucketCount: number;
	durationMs: number;
}

export const ANALYTICS_RANGE_SPECS: Record<AnalyticsRange, AnalyticsRangeSpec> = {
	'24h': {
		id: '24h',
		label: 'Letzte 24 Stunden',
		shortLabel: '24 Std.',
		unit: 'hour',
		bucketCount: 24,
		durationMs: 24 * 60 * 60 * 1000
	},
	'7d': {
		id: '7d',
		label: 'Letzte 7 Tage',
		shortLabel: '7 Tage',
		unit: 'day',
		bucketCount: 7,
		durationMs: 7 * 24 * 60 * 60 * 1000
	},
	'30d': {
		id: '30d',
		label: 'Letzte 30 Tage',
		shortLabel: '30 Tage',
		unit: 'day',
		bucketCount: 30,
		durationMs: 30 * 24 * 60 * 60 * 1000
	},
	'90d': {
		id: '90d',
		label: 'Letzte 90 Tage',
		shortLabel: '90 Tage',
		unit: 'day',
		bucketCount: 90,
		durationMs: 90 * 24 * 60 * 60 * 1000
	},
	'12m': {
		id: '12m',
		label: 'Letzte 12 Monate',
		shortLabel: '12 Mon.',
		unit: 'month',
		bucketCount: 12,
		durationMs: 365 * 24 * 60 * 60 * 1000
	},
	all: {
		id: 'all',
		label: 'Gesamtzeitraum',
		shortLabel: 'Gesamt',
		unit: 'month',
		bucketCount: 12,
		durationMs: 0
	}
};

export interface PublicDashboardSetupStatus {
	trackingConfigured: boolean;
	apiConfigured: boolean;
	authMode: 'token' | 'login' | 'none';
	domains: string | null;
	websiteId: string | null;
	timezone: string;
	dashboardUrl: string | null;
}

export interface MetricDelta {
	value: number;
	prev: number | null;
	changePct: number | null;
}

export interface AnalyticsSummary {
	activeVisitors: number;
	pageviews: MetricDelta;
	visitors: MetricDelta;
	visits: MetricDelta;
	bounceRate: MetricDelta;
	avgDurationSec: MetricDelta;
}

export interface TimeSeriesPoint {
	timestamp: string;
	pageviews: number;
	sessions: number;
}

export interface MetricRow {
	label: string;
	value: number;
	sharePct: number;
}

export interface EnrichedPageRow {
	path: string;
	views: number;
	sharePct: number;
	sectionKey: ContentType | 'site';
	sectionLabel: string;
	title: string;
	postId: number | null;
	issueNumber: number | null;
	topic: string | null;
	status: ContentStatus | null;
	publicUrl: string;
	editUrl: string | null;
}

export interface SectionAggregateRow {
	key: ContentType | 'site';
	label: string;
	views: number;
	sharePct: number;
	matchedPages: number;
}

export interface TopicAggregateRow {
	topic: string;
	views: number;
	sharePct: number;
	pages: number;
}

export interface ArticlePerformanceRow {
	postId: number;
	slug: string;
	issueNumber: number | null;
	title: string;
	sectionKey: ContentType;
	sectionLabel: string;
	topic: string | null;
	status: ContentStatus;
	publishedAt: string | null;
	publicUrl: string;
	editUrl: string;
	totalViews: number;
	last7dViews: number;
	prev7dViews: number;
	weekTrendPct: number | null;
	rangeViews: number;
	sharePct: number;
}

export interface ArticleTotalsSummary {
	publishedCount: number;
	withViewsAllTime: number;
	withViewsLast7d: number;
	totalViewsAllTime: number;
	totalViewsLast7d: number;
	totalViewsPrev7d: number;
	weekTrendPct: number | null;
}

export interface ArticleStatsSummary {
	postId: number;
	totalViews: number;
	last7dViews: number;
	prev7dViews: number;
	weekTrendPct: number | null;
}

export interface CmsArticleStatsPayload {
	status: 'ready' | 'not_configured' | 'missing_credentials' | 'error';
	fetchedAt: string;
	errorMessage: string | null;
	stats: Record<number, ArticleStatsSummary>;
}

export interface AnalyticsDashboardPayload {
	status: 'ready' | 'not_configured' | 'missing_credentials' | 'error';
	demo: boolean;
	range: AnalyticsRange;
	rangeLabel: string;
	unit: 'hour' | 'day' | 'month';
	startAt: number;
	endAt: number;
	fetchedAt: string;
	setup: PublicDashboardSetupStatus;
	errorMessage: string | null;
	summary: AnalyticsSummary | null;
	series: TimeSeriesPoint[];
	articles: ArticlePerformanceRow[];
	articleTotals: ArticleTotalsSummary;
	pages: EnrichedPageRow[];
	sections: SectionAggregateRow[];
	topics: TopicAggregateRow[];
	referrers: MetricRow[];
	browsers: MetricRow[];
	os: MetricRow[];
	devices: MetricRow[];
	countries: MetricRow[];
}
