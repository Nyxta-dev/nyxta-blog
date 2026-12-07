import type { RequestHandler } from './$types';
import {
	COLLECT_MAX_BYTES,
	checkCollectRateLimit,
	extractClientIp,
	forwardUmamiEvent,
	getUmamiConfig,
	requestDeclinesTracking,
	sanitizeCollectPayload
} from '#lib/server/analytics';

export const POST: RequestHandler = async ({ request, url, locals, getClientAddress }) => {
	const config = getUmamiConfig();
	if (!config) {
		return new Response('Not Found', { status: 404 });
	}

	// Never track logged-in editors or visitors sending DNT / Global Privacy Control.
	if (locals.session || requestDeclinesTracking(request.headers)) {
		return new Response(null, {
			status: 204,
			headers: { 'Cache-Control': 'no-store' }
		});
	}

	// Require same-origin requests to prevent third-party/script abuse of the first-party proxy.
	const origin = request.headers.get('origin');
	const secFetchSite = (request.headers.get('sec-fetch-site') || '').trim().toLowerCase();
	const isSameOrigin = origin ? origin === url.origin : secFetchSite === 'same-origin';
	if (!isSameOrigin) {
		return new Response('Forbidden', {
			status: 403,
			headers: { 'Cache-Control': 'no-store' }
		});
	}

	let fallbackIp: string | null = null;
	try {
		fallbackIp = getClientAddress();
	} catch {}
	const clientIp = extractClientIp(request.headers, fallbackIp);
	if (!checkCollectRateLimit(clientIp ?? fallbackIp ?? 'unknown')) {
		return new Response('Too Many Requests', {
			status: 429,
			headers: {
				'Cache-Control': 'no-store',
				'Retry-After': '60'
			}
		});
	}

	const declaredLength = Number(request.headers.get('content-length') || '0');
	if (Number.isFinite(declaredLength) && declaredLength > COLLECT_MAX_BYTES) {
		return new Response('Payload Too Large', {
			status: 413,
			headers: { 'Cache-Control': 'no-store' }
		});
	}

	let rawText = '';
	try {
		rawText = await request.text();
	} catch {
		return new Response('Bad Request', { status: 400 });
	}

	if (Buffer.byteLength(rawText, 'utf-8') > COLLECT_MAX_BYTES) {
		return new Response('Payload Too Large', {
			status: 413,
			headers: { 'Cache-Control': 'no-store' }
		});
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(rawText);
	} catch {
		return new Response('Bad Request', { status: 400 });
	}

	const sanitized = sanitizeCollectPayload(parsed, config.websiteId);
	if (!sanitized.ok) {
		if (sanitized.reason === 'excluded_path') {
			return new Response(null, {
				status: 204,
				headers: { 'Cache-Control': 'no-store' }
			});
		}
		if (sanitized.reason === 'website_mismatch') {
			return new Response('Forbidden', {
				status: 403,
				headers: { 'Cache-Control': 'no-store' }
			});
		}
		return new Response('Bad Request', {
			status: 400,
			headers: { 'Cache-Control': 'no-store' }
		});
	}

	const forwarded = await forwardUmamiEvent(config, sanitized.body, {
		userAgent: request.headers.get('user-agent'),
		acceptLanguage: request.headers.get('accept-language'),
		clientIp,
		umamiCache: request.headers.get('x-umami-cache')
	});

	if (!forwarded.ok) {
		return new Response(null, {
			status: forwarded.status,
			headers: { 'Cache-Control': 'no-store' }
		});
	}

	return new Response(forwarded.body, {
		status: forwarded.status,
		headers: {
			'Content-Type': forwarded.contentType,
			'Cache-Control': 'no-store'
		}
	});
};
