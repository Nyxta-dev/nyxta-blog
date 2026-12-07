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

export function extractClientIp(headers: Headers, fallbackAddress?: string | null): string | null {
	const xff = headers.get('x-forwarded-for');
	const candidate = xff
		? xff.split(',')[0]?.trim()
		: (headers.get('x-real-ip') || fallbackAddress || '').trim();

	if (!candidate || /[\r\n\s]/.test(candidate) || candidate.length > 64) {
		return null;
	}
	return candidate;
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
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(4000)
		});

		const text = await res.text();
		const contentType = res.headers.get('content-type') || 'text/plain; charset=utf-8';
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
