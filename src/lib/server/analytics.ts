import net from 'node:net';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;
const SAFE_PATH_RE = /^\/[a-zA-Z0-9._/-]*$/;

const EXCLUDED_PATH_PREFIXES = ['/cms', '/api', '/stats'];
const SCRIPT_CACHE_TTL_MS = 60 * 60 * 1000;
const SCRIPT_MAX_BYTES = 256 * 1024;
export const COLLECT_MAX_BYTES = 8 * 1024;

export interface UmamiConfig {
	internalUrl: string;
	websiteId: string;
	domains: string | null;
	scriptPath: string;
	collectPath: string;
}

export interface PublicAnalyticsConfig {
	enabled: boolean;
	websiteId: string | null;
	domains: string | null;
	scriptSrc: string;
	hostUrl: string;
}

interface CachedScript {
	url: string;
	body: string;
	expiresAt: number;
}

let scriptCache: CachedScript | null = null;

export function clearUmamiScriptCache(): void {
	scriptCache = null;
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

function normalizeUpstreamPath(raw: string | undefined, fallback: string): string {
	const trimmed = (raw || '').trim();
	if (!trimmed) return fallback;
	const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
	if (!SAFE_PATH_RE.test(withSlash) || withSlash.includes('..')) {
		return fallback;
	}
	return withSlash;
}

function parseDomains(raw: string | undefined, fallbackSiteUrl: string | undefined): string | null {
	const explicit = (raw || '')
		.split(',')
		.map((part) => part.trim().toLowerCase())
		.filter((part) => part.length > 0 && SAFE_HOSTNAME_RE.test(part));

	if (explicit.length > 0) {
		return Array.from(new Set(explicit)).join(',');
	}

	const site = normalizeHttpUrl(fallbackSiteUrl);
	if (!site) return null;
	try {
		const hostname = new URL(site).hostname.toLowerCase();
		if (hostname && SAFE_HOSTNAME_RE.test(hostname)) {
			return hostname;
		}
	} catch {}
	return null;
}

export function getUmamiConfig(): UmamiConfig | null {
	const internalUrl = normalizeHttpUrl(process.env.UMAMI_INTERNAL_URL);
	const websiteId = (process.env.UMAMI_WEBSITE_ID || '').trim();
	if (!internalUrl || !UUID_RE.test(websiteId)) {
		return null;
	}

	return {
		internalUrl,
		websiteId,
		domains: parseDomains(process.env.UMAMI_DOMAINS, process.env.PUBLIC_SITE_URL),
		scriptPath: normalizeUpstreamPath(process.env.UMAMI_SCRIPT_PATH, '/script.js'),
		collectPath: normalizeUpstreamPath(process.env.UMAMI_COLLECT_PATH, '/api/send')
	};
}

export function requestDeclinesTracking(headers: Headers): boolean {
	const dnt = (headers.get('dnt') || '').trim();
	const gpc = (headers.get('sec-gpc') || '').trim();
	return dnt === '1' || gpc === '1';
}

export function getPublicAnalyticsConfig(options?: {
	declined?: boolean;
	isAuthenticated?: boolean;
}): PublicAnalyticsConfig {
	const config = getUmamiConfig();
	if (!config || options?.declined || options?.isAuthenticated) {
		return {
			enabled: false,
			websiteId: null,
			domains: null,
			scriptSrc: '/stats/script.js',
			hostUrl: '/stats'
		};
	}

	return {
		enabled: true,
		websiteId: config.websiteId,
		domains: config.domains,
		scriptSrc: '/stats/script.js',
		hostUrl: '/stats'
	};
}

function isExcludedPath(pathname: string): boolean {
	const normalized = pathname.toLowerCase();
	return EXCLUDED_PATH_PREFIXES.some(
		(prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
	);
}

function stripUrlQueryAndHash(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed) return '/';
	try {
		const parsed = new URL(trimmed, 'https://nyxta.local');
		return parsed.pathname || '/';
	} catch {
		const withoutHash = trimmed.split('#')[0] || '/';
		const withoutQuery = withoutHash.split('?')[0] || '/';
		return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
	}
}

function sanitizeReferrer(raw: unknown): string | undefined {
	if (typeof raw !== 'string') return undefined;
	const trimmed = raw.trim();
	if (!trimmed) return '';
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
			return `${parsed.origin}${parsed.pathname}`;
		}
		return '';
	} catch {
		return '';
	}
}

export type SanitizeCollectResult =
	| { ok: true; body: { type: 'event'; payload: Record<string, unknown> } }
	| { ok: false; reason: 'invalid' | 'website_mismatch' | 'excluded_path' };

/**
 * Validates and privacy-sanitizes an incoming Umami collect payload:
 * - Accepts only `type: "event"` (no user `identify` calls).
 * - Enforces that `payload.website` matches the configured website ID.
 * - Drops `/cms`, `/api`, and `/stats` paths.
 * - Strips query parameters and URL fragments from both `url` and `referrer`.
 */
export function sanitizeCollectPayload(
	raw: unknown,
	expectedWebsiteId: string
): SanitizeCollectResult {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return { ok: false, reason: 'invalid' };
	}

	const record = raw as Record<string, unknown>;
	if (record.type !== 'event') {
		return { ok: false, reason: 'invalid' };
	}

	const payload = record.payload;
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
		return { ok: false, reason: 'invalid' };
	}

	const p = payload as Record<string, unknown>;
	if (typeof p.website !== 'string' || p.website.trim() !== expectedWebsiteId) {
		return { ok: false, reason: 'website_mismatch' };
	}

	const cleanUrl = typeof p.url === 'string' ? stripUrlQueryAndHash(p.url) : '/';
	if (isExcludedPath(cleanUrl)) {
		return { ok: false, reason: 'excluded_path' };
	}

	const sanitized: Record<string, unknown> = {
		website: expectedWebsiteId,
		url: cleanUrl
	};

	const stringFields = ['hostname', 'screen', 'language', 'title', 'name', 'tag'] as const;
	for (const key of stringFields) {
		if (typeof p[key] === 'string') {
			sanitized[key] = (p[key] as string).slice(0, 500);
		}
	}

	const referrer = sanitizeReferrer(p.referrer);
	if (referrer !== undefined) {
		sanitized.referrer = referrer.slice(0, 500);
	}

	if (p.data && typeof p.data === 'object' && !Array.isArray(p.data)) {
		sanitized.data = p.data;
	}

	return {
		ok: true,
		body: {
			type: 'event',
			payload: sanitized
		}
	};
}

function normalizeValidIp(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (!trimmed || /[\r\n\s]/.test(trimmed) || trimmed.length > 64) return null;
	return net.isIP(trimmed) !== 0 ? trimmed : null;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
	const clean = ip.toLowerCase().replace(/^::ffff:/, '');
	if (net.isIPv4(clean)) {
		const parts = clean.split('.').map(Number);
		const [a, b] = parts;
		if (a === 10 || a === 127 || a === 0) return true;
		if (a === 172 && b >= 16 && b <= 31) return true;
		if (a === 192 && b === 168) return true;
		if (a === 169 && b === 254) return true;
		if (a === 100 && b >= 64 && b <= 127) return true;
		return false;
	}
	if (clean === '::1' || clean === '::') return true;
	if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return true;
	return false;
}

/**
 * Extracts a validated client IP from reverse-proxy headers without trusting attacker-prepended
 * X-Forwarded-For entries: scans X-Forwarded-For right-to-left skipping private proxy hops.
 */
export function extractClientIp(headers: Headers, fallbackAddress?: string | null): string | null {
	const xRealIp = normalizeValidIp(headers.get('x-real-ip'));
	const xff = headers.get('x-forwarded-for');

	if (xff) {
		const hops = xff
			.split(',')
			.map((part) => normalizeValidIp(part))
			.filter((ip): ip is string => ip !== null);
		for (let i = hops.length - 1; i >= 0; i--) {
			if (!isPrivateOrLoopbackIp(hops[i])) {
				return hops[i];
			}
		}
		if (hops.length > 0) {
			return hops[hops.length - 1];
		}
	}

	if (xRealIp) return xRealIp;
	return normalizeValidIp(fallbackAddress);
}

const COLLECT_RATE_LIMIT_MAX = 60;
const COLLECT_RATE_LIMIT_WINDOW_MS = 60_000;
const COLLECT_RATE_LIMIT_MAX_BUCKETS = 4096;

const collectRateBuckets = new Map<string, { count: number; resetAt: number }>();

export function clearCollectRateLimitForTests(): void {
	collectRateBuckets.clear();
}

export function checkCollectRateLimit(key: string, now = Date.now()): boolean {
	const bucketKey = key || 'unknown';
	const existing = collectRateBuckets.get(bucketKey);
	if (!existing || existing.resetAt <= now) {
		if (collectRateBuckets.size >= COLLECT_RATE_LIMIT_MAX_BUCKETS) {
			for (const [k, v] of collectRateBuckets) {
				if (v.resetAt <= now) collectRateBuckets.delete(k);
			}
			if (collectRateBuckets.size >= COLLECT_RATE_LIMIT_MAX_BUCKETS) {
				const oldestKey = collectRateBuckets.keys().next().value;
				if (oldestKey !== undefined) collectRateBuckets.delete(oldestKey);
			}
		}
		collectRateBuckets.set(bucketKey, { count: 1, resetAt: now + COLLECT_RATE_LIMIT_WINDOW_MS });
		return true;
	}
	if (existing.count >= COLLECT_RATE_LIMIT_MAX) {
		return false;
	}
	existing.count += 1;
	return true;
}

export async function fetchUmamiScript(
	config: UmamiConfig,
	fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; body: string } | { ok: false; status: number }> {
	const targetUrl = `${config.internalUrl}${config.scriptPath}`;
	const now = Date.now();
	if (scriptCache && scriptCache.url === targetUrl && scriptCache.expiresAt > now) {
		return { ok: true, body: scriptCache.body };
	}

	try {
		const res = await fetchImpl(targetUrl, {
			method: 'GET',
			headers: { Accept: 'application/javascript, text/javascript, */*;q=0.1' },
			redirect: 'error',
			signal: AbortSignal.timeout(5000)
		});
		if (!res.ok) {
			return { ok: false, status: 502 };
		}

		const contentType = (res.headers.get('content-type') || '').toLowerCase();
		if (
			contentType &&
			!contentType.includes('javascript') &&
			!contentType.includes('ecmascript')
		) {
			return { ok: false, status: 502 };
		}

		const body = await res.text();
		if (!body || Buffer.byteLength(body, 'utf-8') > SCRIPT_MAX_BYTES) {
			return { ok: false, status: 502 };
		}

		scriptCache = {
			url: targetUrl,
			body,
			expiresAt: now + SCRIPT_CACHE_TTL_MS
		};
		return { ok: true, body };
	} catch {
		if (scriptCache && scriptCache.url === targetUrl) {
			return { ok: true, body: scriptCache.body };
		}
		return { ok: false, status: 502 };
	}
}

export async function forwardUmamiEvent(
	config: UmamiConfig,
	body: { type: 'event'; payload: Record<string, unknown> },
	meta: {
		userAgent?: string | null;
		acceptLanguage?: string | null;
		clientIp?: string | null;
		umamiCache?: string | null;
	},
	fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; status: number; body: string; contentType: string } | { ok: false; status: number }> {
	const targetUrl = `${config.internalUrl}${config.collectPath}`;
	const headers: Record<string, string> = {
		'Content-Type': 'application/json'
	};
	if (meta.userAgent) headers['User-Agent'] = meta.userAgent.slice(0, 512);
	if (meta.acceptLanguage) headers['Accept-Language'] = meta.acceptLanguage.slice(0, 128);
	if (meta.clientIp) headers['X-Forwarded-For'] = meta.clientIp;
	if (meta.umamiCache && !/[\r\n]/.test(meta.umamiCache) && meta.umamiCache.length <= 2048) {
		headers['x-umami-cache'] = meta.umamiCache;
	}

	try {
		const res = await fetchImpl(targetUrl, {
			method: 'POST',
			headers,
			redirect: 'error',
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(4000)
		});

		const text = await res.text();
		const rawContentType = (res.headers.get('content-type') || '').toLowerCase();
		const contentType = rawContentType.includes('application/json')
			? 'application/json; charset=utf-8'
			: 'text/plain; charset=utf-8';
		return {
			ok: true,
			status: res.status,
			body: text,
			contentType
		};
	} catch {
		return { ok: false, status: 502 };
	}
}
