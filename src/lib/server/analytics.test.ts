import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	checkCollectRateLimit,
	clearCollectRateLimitForTests,
	clearUmamiScriptCache,
	extractClientIp,
	fetchUmamiScript,
	forwardUmamiEvent,
	getPublicAnalyticsConfig,
	getUmamiConfig,
	requestDeclinesTracking,
	sanitizeCollectPayload
} from './analytics';

const ENV_KEYS = [
	'UMAMI_INTERNAL_URL',
	'UMAMI_WEBSITE_ID',
	'UMAMI_DOMAINS',
	'UMAMI_SCRIPT_PATH',
	'UMAMI_COLLECT_PATH',
	'PUBLIC_SITE_URL'
] as const;

const VALID_UUID = '11111111-2222-4333-8444-555555555555';

const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
for (const key of ENV_KEYS) savedEnv[key] = process.env[key];

beforeEach(() => {
	clearUmamiScriptCache();
	for (const key of ENV_KEYS) delete process.env[key];
});

afterEach(() => {
	clearUmamiScriptCache();
	for (const key of ENV_KEYS) {
		if (savedEnv[key] === undefined) delete process.env[key];
		else process.env[key] = savedEnv[key];
	}
});

describe('getUmamiConfig', () => {
	it('returns null when required variables are missing or invalid', () => {
		expect(getUmamiConfig()).toBeNull();

		process.env.UMAMI_INTERNAL_URL = 'http://umami.tenant-root.svc.cozy.local:3000';
		process.env.UMAMI_WEBSITE_ID = 'not-a-uuid';
		expect(getUmamiConfig()).toBeNull();

		process.env.UMAMI_INTERNAL_URL = 'javascript:alert(1)';
		process.env.UMAMI_WEBSITE_ID = VALID_UUID;
		expect(getUmamiConfig()).toBeNull();
	});

	it('normalizes URL, defaults paths, and derives domains from PUBLIC_SITE_URL', () => {
		process.env.UMAMI_INTERNAL_URL = 'http://umami.tenant-root.svc.cozy.local:3000///';
		process.env.UMAMI_WEBSITE_ID = VALID_UUID;
		process.env.PUBLIC_SITE_URL = 'https://nyxta.dev/';

		expect(getUmamiConfig()).toEqual({
			internalUrl: 'http://umami.tenant-root.svc.cozy.local:3000',
			websiteId: VALID_UUID,
			domains: 'nyxta.dev',
			scriptPath: '/script.js',
			collectPath: '/api/send'
		});
	});

	it('sanitizes explicit domains and rejects unsafe path traversal overrides', () => {
		process.env.UMAMI_INTERNAL_URL = 'https://stats.internal';
		process.env.UMAMI_WEBSITE_ID = VALID_UUID;
		process.env.UMAMI_DOMAINS = 'Nyxta.dev, www.nyxta.dev, bad host!, nyxta.dev';
		process.env.UMAMI_SCRIPT_PATH = '/../etc/passwd';
		process.env.UMAMI_COLLECT_PATH = 'custom/collect';

		expect(getUmamiConfig()).toEqual({
			internalUrl: 'https://stats.internal',
			websiteId: VALID_UUID,
			domains: 'nyxta.dev,www.nyxta.dev',
			scriptPath: '/script.js',
			collectPath: '/custom/collect'
		});
	});
});

describe('requestDeclinesTracking & getPublicAnalyticsConfig', () => {
	it('detects DNT and Sec-GPC headers', () => {
		expect(requestDeclinesTracking(new Headers())).toBe(false);
		expect(requestDeclinesTracking(new Headers({ dnt: '0', 'sec-gpc': '0' }))).toBe(false);
		expect(requestDeclinesTracking(new Headers({ dnt: '1' }))).toBe(true);
		expect(requestDeclinesTracking(new Headers({ 'sec-gpc': '1' }))).toBe(true);
	});

	it('disables public config for declined or authenticated visitors', () => {
		process.env.UMAMI_INTERNAL_URL = 'http://umami:3000';
		process.env.UMAMI_WEBSITE_ID = VALID_UUID;
		process.env.PUBLIC_SITE_URL = 'https://nyxta.dev';

		expect(getPublicAnalyticsConfig()).toEqual({
			enabled: true,
			websiteId: VALID_UUID,
			domains: 'nyxta.dev',
			scriptSrc: '/stats/script.js',
			hostUrl: '/stats'
		});

		expect(getPublicAnalyticsConfig({ declined: true }).enabled).toBe(false);
		expect(getPublicAnalyticsConfig({ isAuthenticated: true }).enabled).toBe(false);
	});
});

describe('sanitizeCollectPayload', () => {
	it('accepts valid event payloads and strips query strings and hashes from url and referrer', () => {
		const res = sanitizeCollectPayload(
			{
				type: 'event',
				payload: {
					website: VALID_UUID,
					url: '/posts/wazuh-siem?token=secret#section-2',
					referrer: 'https://duckduckgo.com/search?q=private+query#top',
					hostname: 'nyxta.dev',
					screen: '1920x1080',
					language: 'de-DE',
					title: 'Wazuh SIEM'
				}
			},
			VALID_UUID
		);

		expect(res).toEqual({
			ok: true,
			body: {
				type: 'event',
				payload: {
					website: VALID_UUID,
					url: '/posts/wazuh-siem',
					referrer: 'https://duckduckgo.com/search',
					hostname: 'nyxta.dev',
					screen: '1920x1080',
					language: 'de-DE',
					title: 'Wazuh SIEM'
				}
			}
		});
	});

	it('rejects identify payloads and mismatched website IDs', () => {
		expect(
			sanitizeCollectPayload({ type: 'identify', payload: { website: VALID_UUID } }, VALID_UUID)
		).toEqual({ ok: false, reason: 'invalid' });

		expect(
			sanitizeCollectPayload(
				{ type: 'event', payload: { website: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', url: '/' } },
				VALID_UUID
			)
		).toEqual({ ok: false, reason: 'website_mismatch' });
	});

	it('drops CMS, API, and stats paths', () => {
		for (const path of ['/cms', '/cms/login', '/api/posts', '/stats/script.js']) {
			expect(
				sanitizeCollectPayload(
					{ type: 'event', payload: { website: VALID_UUID, url: path } },
					VALID_UUID
				)
			).toEqual({ ok: false, reason: 'excluded_path' });
		}
	});
});

describe('extractClientIp & rate limiting', () => {
	it('ignores attacker-prepended X-Forwarded-For hops, skips private proxy hops, and validates IP format', () => {
		expect(
			extractClientIp(new Headers({ 'x-forwarded-for': '203.0.113.10, 10.0.0.1' }), '127.0.0.1')
		).toBe('203.0.113.10');
		expect(
			extractClientIp(
				new Headers({ 'x-forwarded-for': '1.2.3.4, 203.0.113.10, 10.0.0.1' }),
				'127.0.0.1'
			)
		).toBe('203.0.113.10');
		expect(extractClientIp(new Headers({ 'x-real-ip': '2001:db8::1' }), '127.0.0.1')).toBe(
			'2001:db8::1'
		);
		expect(extractClientIp(new Headers(), '198.51.100.4')).toBe('198.51.100.4');
		expect(extractClientIp(new Headers({ 'x-real-ip': '1.2.3.4 evil' }))).toBeNull();
		expect(extractClientIp(new Headers({ 'x-forwarded-for': 'not-an-ip' }))).toBeNull();
		expect(extractClientIp(new Headers(), '1.2.3.4\r\nEvil: 1')).toBeNull();
	});

	it('rate-limits excessive collect events per IP and resets after the window', () => {
		clearCollectRateLimitForTests();
		const base = 1_700_000_000_000;
		for (let i = 0; i < 60; i++) {
			expect(checkCollectRateLimit('203.0.113.55', base + i)).toBe(true);
		}
		expect(checkCollectRateLimit('203.0.113.55', base + 1000)).toBe(false);
		expect(checkCollectRateLimit('203.0.113.55', base + 61_000)).toBe(true);
	});
});

describe('fetchUmamiScript & forwardUmamiEvent', () => {
	const config = {
		internalUrl: 'http://umami.internal:3000',
		websiteId: VALID_UUID,
		domains: 'nyxta.dev',
		scriptPath: '/script.js',
		collectPath: '/api/send'
	};

	it('fetches and caches the tracker script, rejecting non-JavaScript responses', async () => {
		const mockFetch = vi.fn(async () =>
			new Response('console.log("umami");', {
				status: 200,
				headers: { 'content-type': 'application/javascript; charset=utf-8' }
			})
		) as unknown as typeof fetch;

		const first = await fetchUmamiScript(config, mockFetch);
		const second = await fetchUmamiScript(config, mockFetch);
		expect(first).toEqual({ ok: true, body: 'console.log("umami");' });
		expect(second).toEqual({ ok: true, body: 'console.log("umami");' });
		expect(mockFetch).toHaveBeenCalledTimes(1);

		clearUmamiScriptCache();
		const htmlFetch = vi.fn(async () =>
			new Response('<html>error</html>', {
				status: 200,
				headers: { 'content-type': 'text/html' }
			})
		) as unknown as typeof fetch;
		expect(await fetchUmamiScript(config, htmlFetch)).toEqual({ ok: false, status: 502 });
	});

	it('forwards sanitized events with minimal headers and no cookies', async () => {
		let capturedHeaders: Record<string, string> = {};
		let capturedUrl = '';
		const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			capturedUrl = String(input);
			capturedHeaders = (init?.headers as Record<string, string>) || {};
			return new Response('{"cache":"tok"}', {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});
		}) as unknown as typeof fetch;

		const res = await forwardUmamiEvent(
			config,
			{ type: 'event', payload: { website: VALID_UUID, url: '/posts/test' } },
			{
				userAgent: 'Mozilla/5.0',
				acceptLanguage: 'de-DE',
				clientIp: '203.0.113.5',
				umamiCache: 'opaque-cache-token'
			},
			mockFetch
		);

		expect(capturedUrl).toBe('http://umami.internal:3000/api/send');
		expect(capturedHeaders['Content-Type']).toBe('application/json');
		expect(capturedHeaders['User-Agent']).toBe('Mozilla/5.0');
		expect(capturedHeaders['Accept-Language']).toBe('de-DE');
		expect(capturedHeaders['X-Forwarded-For']).toBe('203.0.113.5');
		expect(capturedHeaders['x-umami-cache']).toBe('opaque-cache-token');
		expect(capturedHeaders['Cookie']).toBeUndefined();
		expect(capturedHeaders['Authorization']).toBeUndefined();
		expect(res).toEqual({
			ok: true,
			status: 200,
			body: '{"cache":"tok"}',
			contentType: 'application/json; charset=utf-8'
		});
	});
});
