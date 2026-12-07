import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Post } from './db';
import {
	clearUmamiAuthCache,
	enrichPagesWithPosts,
	fetchAnalyticsDashboard,
	getUmamiDashboardConfig,
	normalizeAnalyticsRange,
	normalizeUmamiMetricsResponse,
	normalizeUmamiSeriesResponse,
	normalizeUmamiStatsResponse
} from './analyticsDashboard';

const ENV_KEYS = [
	'UMAMI_INTERNAL_URL',
	'UMAMI_WEBSITE_ID',
	'UMAMI_DOMAINS',
	'UMAMI_API_TOKEN',
	'UMAMI_USERNAME',
	'UMAMI_PASSWORD',
	'UMAMI_API_PREFIX',
	'UMAMI_TIMEZONE',
	'UMAMI_DASHBOARD_URL',
	'PUBLIC_SITE_URL'
] as const;

const VALID_UUID = '11111111-2222-4333-8444-555555555555';
const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
for (const key of ENV_KEYS) savedEnv[key] = process.env[key];

function makePost(overrides: Partial<Post> & Pick<Post, 'id' | 'slug' | 'title'>): Post {
	return {
		issue_number: 1,
		type: 'beitrag',
		excerpt: 'Kurzfassung',
		body_md: 'Inhalt',
		topic: 'SOC',
		tags: [],
		folder_id: null,
		cover_image: null,
		cover_caption: null,
		author_name: 'Cedric',
		author_handle: 'cedric',
		status: 'published',
		reviewed_at: '2026-12-01',
		review_interval: '12m',
		license: 'CC-BY-SA-4.0',
		related: [],
		sources: [],
		ai_assist: null,
		meta: {},
		published_at: '2026-12-01T10:00:00Z',
		created_at: '2026-12-01T10:00:00Z',
		updated_at: '2026-12-01T10:00:00Z',
		...overrides
	};
}

beforeEach(() => {
	clearUmamiAuthCache();
	for (const key of ENV_KEYS) delete process.env[key];
});

afterEach(() => {
	clearUmamiAuthCache();
	for (const key of ENV_KEYS) {
		if (savedEnv[key] === undefined) delete process.env[key];
		else process.env[key] = savedEnv[key];
	}
});

describe('getUmamiDashboardConfig & range helpers', () => {
	it('normalizes valid and invalid ranges', () => {
		expect(normalizeAnalyticsRange('24h')).toBe('24h');
		expect(normalizeAnalyticsRange('7D')).toBe('7d');
		expect(normalizeAnalyticsRange('90d')).toBe('90d');
		expect(normalizeAnalyticsRange('12m')).toBe('12m');
		expect(normalizeAnalyticsRange('invalid')).toBe('30d');
		expect(normalizeAnalyticsRange(null)).toBe('30d');
	});

	it('detects tracking vs API credentials and sanitizes overrides', () => {
		expect(getUmamiDashboardConfig()).toMatchObject({
			trackingConfigured: false,
			apiConfigured: false,
			authMode: 'none',
			apiPrefix: '/api',
			timezone: 'Europe/Berlin',
			dashboardUrl: null
		});

		process.env.UMAMI_INTERNAL_URL = 'http://umami.internal:3000';
		process.env.UMAMI_WEBSITE_ID = VALID_UUID;
		process.env.UMAMI_API_PREFIX = '/../bad';
		process.env.UMAMI_TIMEZONE = 'Not/A_Zone';
		process.env.UMAMI_DASHBOARD_URL = 'https://umami.nyxta.dev/';

		expect(getUmamiDashboardConfig()).toMatchObject({
			trackingConfigured: true,
			apiConfigured: false,
			authMode: 'none',
			apiPrefix: '/api',
			timezone: 'Europe/Berlin',
			dashboardUrl: 'https://umami.nyxta.dev'
		});

		process.env.UMAMI_API_TOKEN = 'umami_secret_token';
		expect(getUmamiDashboardConfig()).toMatchObject({
			apiConfigured: true,
			authMode: 'token'
		});
	});
});

describe('Umami response normalizers (v2 & v3)', () => {
	it('normalizes Umami v2 { value, prev } stats and { x } active payloads', () => {
		const summary = normalizeUmamiStatsResponse(
			{
				pageviews: { value: 1200, prev: 1000 },
				visitors: { value: 500, prev: 400 },
				visits: { value: 600, prev: 500 },
				bounces: { value: 240, prev: 250 },
				totaltime: { value: 72000, prev: 50000 }
			},
			[{ x: 7 }]
		);

		expect(summary).toEqual({
			activeVisitors: 7,
			pageviews: { value: 1200, prev: 1000, changePct: 20 },
			visitors: { value: 500, prev: 400, changePct: 25 },
			visits: { value: 600, prev: 500, changePct: 20 },
			bounceRate: { value: 40, prev: 50, changePct: -10 },
			avgDurationSec: { value: 120, prev: 100, changePct: 20 }
		});
	});

	it('normalizes Umami v3 flat stats + comparison and { visitors } active payloads', () => {
		const summary = normalizeUmamiStatsResponse(
			{
				pageviews: 300,
				visitors: 150,
				visits: 200,
				bounces: 50,
				totaltime: 18000,
				comparison: {
					pageviews: 250,
					visitors: 150,
					visits: 200,
					bounces: 60,
					totaltime: 16000
				}
			},
			{ visitors: 3 }
		);

		expect(summary.activeVisitors).toBe(3);
		expect(summary.pageviews).toEqual({ value: 300, prev: 250, changePct: 20 });
		expect(summary.bounceRate).toEqual({ value: 25, prev: 30, changePct: -5 });
		expect(summary.avgDurationSec).toEqual({ value: 90, prev: 80, changePct: 12.5 });
	});

	it('merges pageviews and sessions series chronologically', () => {
		const series = normalizeUmamiSeriesResponse({
			pageviews: [
				{ x: '2026-12-06', y: 90 },
				{ x: '2026-12-05', y: 40 }
			],
			sessions: [
				{ x: '2026-12-05', y: 25 },
				{ x: '2026-12-07', y: 12 }
			]
		});

		expect(series).toEqual([
			{ timestamp: '2026-12-05T00:00:00.000Z', pageviews: 40, sessions: 25 },
			{ timestamp: '2026-12-06T00:00:00.000Z', pageviews: 90, sessions: 0 },
			{ timestamp: '2026-12-07T00:00:00.000Z', pageviews: 0, sessions: 12 }
		]);
	});

	it('normalizes metric breakdowns with share percentages and fallback label', () => {
		const rows = normalizeUmamiMetricsResponse(
			[
				{ x: '', y: 60 },
				{ x: 'github.com', y: 40 },
				{ x: 'ignored', y: 0 }
			],
			{ emptyLabel: 'Direkt' }
		);

		expect(rows).toEqual([
			{ label: 'Direkt', value: 60, sharePct: 60 },
			{ label: 'github.com', value: 40, sharePct: 40 }
		]);
	});
});

describe('enrichPagesWithPosts', () => {
	it('matches canonical and legacy paths to CMS content and aggregates sections and topics', () => {
		const posts: Post[] = [
			makePost({
				id: 10,
				issue_number: 4,
				type: 'beitrag',
				slug: 'crowdsec-waf',
				title: 'CrowdSec WAF im Betrieb',
				topic: 'Netzwerk'
			}),
			makePost({
				id: 22,
				issue_number: null,
				type: 'use-case',
				slug: 'kerberoasting',
				title: 'Kerberoasting erkennen',
				topic: 'Detection Engineering'
			})
		];

		const result = enrichPagesWithPosts(
			[
				{ label: '/posts/crowdsec-waf/', value: 80, sharePct: 0 },
				{ label: '/posts/crowdsec-waf?ref=hn', value: 20, sharePct: 0 },
				{ label: '/use-cases/kerberoasting', value: 50, sharePct: 0 },
				{ label: '/posts/kerberoasting', value: 10, sharePct: 0 },
				{ label: '/', value: 40, sharePct: 0 },
				{ label: '/cms/analytics', value: 999, sharePct: 0 }
			],
			posts
		);

		// /cms/* must be excluded; /posts/crowdsec-waf/ and ?ref=hn merged to 100
		expect(result.pages.map((p) => [p.path, p.views, p.editUrl])).toEqual([
			['/posts/crowdsec-waf', 100, '/cms?id=10'],
			['/use-cases/kerberoasting', 50, '/cms?id=22'],
			['/', 40, null],
			['/posts/kerberoasting', 10, '/cms?id=22']
		]);

		expect(result.pages[0]).toMatchObject({
			title: 'CrowdSec WAF im Betrieb',
			issueNumber: 4,
			sectionKey: 'beitrag',
			topic: 'Netzwerk',
			sharePct: 50
		});

		expect(result.sections).toEqual([
			{ key: 'beitrag', label: 'Beiträge', views: 100, sharePct: 50, matchedPages: 1 },
			{ key: 'use-case', label: 'Use Cases', views: 60, sharePct: 30, matchedPages: 2 },
			{ key: 'site', label: 'Startseite & Meta', views: 40, sharePct: 20, matchedPages: 1 }
		]);

		expect(result.topics).toEqual([
			{ topic: 'Netzwerk', views: 100, sharePct: 62.5, pages: 1 },
			{ topic: 'Detection Engineering', views: 60, sharePct: 37.5, pages: 2 }
		]);
	});
});

describe('fetchAnalyticsDashboard', () => {
	const samplePosts = [
		makePost({
			id: 7,
			issue_number: 2,
			slug: 'siem-architektur',
			title: 'SIEM-Architektur für KMU',
			topic: 'SOC'
		})
	];

	it('returns setup states cleanly when unconfigured or missing credentials, and supports demo mode', async () => {
		const unconfigured = await fetchAnalyticsDashboard({ range: '30d', posts: samplePosts });
		expect(unconfigured.status).toBe('not_configured');
		expect(unconfigured.summary).toBeNull();

		process.env.UMAMI_INTERNAL_URL = 'http://umami.internal:3000';
		process.env.UMAMI_WEBSITE_ID = VALID_UUID;
		const missingCreds = await fetchAnalyticsDashboard({ range: '30d', posts: samplePosts });
		expect(missingCreds.status).toBe('missing_credentials');
		expect(missingCreds.setup.trackingConfigured).toBe(true);
		expect(missingCreds.setup.apiConfigured).toBe(false);

		const demo = await fetchAnalyticsDashboard({ range: '7d', posts: samplePosts, demo: true });
		expect(demo.status).toBe('ready');
		expect(demo.demo).toBe(true);
		expect(demo.series).toHaveLength(7);
		expect(demo.pages.some((p) => p.postId === 7 && p.editUrl === '/cms?id=7')).toBe(true);
	});

	it('authenticates via login, retries on 401, and falls back from type=path to type=url', async () => {
		process.env.UMAMI_INTERNAL_URL = 'http://umami.internal:3000';
		process.env.UMAMI_WEBSITE_ID = VALID_UUID;
		process.env.UMAMI_USERNAME = 'viewer';
		process.env.UMAMI_PASSWORD = 'secret';

		let loginCalls = 0;
		let statsCalls = 0;
		const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(String(input));

			if (url.pathname === '/api/auth/login') {
				loginCalls += 1;
				return new Response(JSON.stringify({ token: `jwt-${loginCalls}` }), { status: 200 });
			}

			const authHeader = (init?.headers as Record<string, string>)?.Authorization;
			if (url.pathname.endsWith('/stats')) {
				statsCalls += 1;
				if (statsCalls === 1) {
					return new Response('Unauthorized', { status: 401 });
				}
				expect(authHeader).toBe('Bearer jwt-2');
				return new Response(
					JSON.stringify({
						pageviews: { value: 420, prev: 350 },
						visitors: { value: 210, prev: 175 },
						visits: { value: 260, prev: 200 },
						bounces: { value: 78, prev: 80 },
						totaltime: { value: 31200, prev: 20000 }
					}),
					{ status: 200 }
				);
			}

			if (url.pathname.endsWith('/active')) {
				return new Response(JSON.stringify({ visitors: 2 }), { status: 200 });
			}

			if (url.pathname.endsWith('/pageviews')) {
				return new Response(
					JSON.stringify({
						pageviews: [{ x: '2026-12-07', y: 420 }],
						sessions: [{ x: '2026-12-07', y: 260 }]
					}),
					{ status: 200 }
				);
			}

			if (url.pathname.endsWith('/metrics')) {
				const type = url.searchParams.get('type');
				if (type === 'path') {
					return new Response('Bad Request', { status: 400 });
				}
				if (type === 'url') {
					return new Response(
						JSON.stringify([
							{ x: '/posts/siem-architektur', y: 300 },
							{ x: '/', y: 120 }
						]),
						{ status: 200 }
					);
				}
				if (type === 'referrer') {
					return new Response(JSON.stringify([{ x: 'duckduckgo.com', y: 180 }]), { status: 200 });
				}
				return new Response(JSON.stringify([]), { status: 200 });
			}

			return new Response('Not Found', { status: 404 });
		}) as unknown as typeof fetch;

		const payload = await fetchAnalyticsDashboard({
			range: '30d',
			posts: samplePosts,
			fetchImpl: mockFetch
		});

		expect(loginCalls).toBe(2);
		expect(payload.status).toBe('ready');
		expect(payload.demo).toBe(false);
		expect(payload.summary?.activeVisitors).toBe(2);
		expect(payload.summary?.pageviews.value).toBe(420);
		expect(payload.pages[0]).toMatchObject({
			path: '/posts/siem-architektur',
			title: 'SIEM-Architektur für KMU',
			postId: 7,
			editUrl: '/cms?id=7',
			views: 300
		});
		expect(payload.referrers).toEqual([
			{ label: 'duckduckgo.com', value: 180, sharePct: 100 }
		]);
	});
});
