import type { Handle } from '@sveltejs/kit/hooks';
import { resolveSession } from '#lib/server/auth';
import { getPostBySlug, listPublishedPosts } from '#lib/server/db';
import { getDrawPublicStatus } from '#lib/server/draw';
import {
	formatLlmsIndex,
	formatPostAsMarkdown,
	markdownResponse,
	prefersMarkdown
} from '#lib/server/agentMarkdown';

const HSTS_HEADER_VALUE = 'max-age=63072000; includeSubDomains';

function shouldSendHsts(url: URL, request: Request): boolean {
	if (url.protocol === 'https:') return true;
	const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
	if (forwardedProto === 'https') return true;
	return process.env.NODE_ENV === 'production';
}

function getDrawFrameOrigin(): string | null {
	const publicUrl = getDrawPublicStatus().publicUrl;
	if (!publicUrl) return null;
	try {
		return new URL(publicUrl).origin;
	} catch {
		return null;
	}
}

function getCanonicalHost(): string | null {
	const raw = (process.env.PUBLIC_SITE_URL || process.env.ORIGIN || '').trim();
	if (!raw) return null;
	try {
		return new URL(raw).hostname.toLowerCase();
	} catch {
		return null;
	}
}

function applySecurityHeaders(response: Response, url: URL, request: Request): Response {
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('X-Frame-Options', 'SAMEORIGIN');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
	response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');

	if (shouldSendHsts(url, request)) {
		response.headers.set('Strict-Transport-Security', HSTS_HEADER_VALUE);
	}

	const csp = response.headers.get('content-security-policy');
	if (csp && csp.includes("frame-src 'self'")) {
		const drawOrigin = getDrawFrameOrigin();
		if (drawOrigin) {
			response.headers.set(
				'Content-Security-Policy',
				csp.replace("frame-src 'self'", `frame-src 'self' ${drawOrigin}`)
			);
		}
	}

	return response;
}

export const handle: Handle = async ({ event, resolve }) => {
	// Permanent canonical redirect when `www.<site>` hits the app directly
	const canonicalHost = getCanonicalHost();
	const requestHost = (
		event.request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
		event.url.hostname
	)
		.split(':')[0]
		.toLowerCase();
	if (canonicalHost && !canonicalHost.startsWith('www.') && requestHost === `www.${canonicalHost}`) {
		const target = `https://${canonicalHost}${event.url.pathname}${event.url.search}`;
		return applySecurityHeaders(
			new Response(null, {
				status: 308,
				headers: { Location: target }
			}),
			event.url,
			event.request
		);
	}

	event.locals.session = await resolveSession(event.cookies);

	// Content negotiation for AI agents and CLI readers sending `Accept: text/markdown`
	if (event.request.method === 'GET' && prefersMarkdown(event.request.headers.get('accept'))) {
		const path = event.url.pathname;
		if (path === '/') {
			const posts = await listPublishedPosts({
				topic: event.url.searchParams.get('topic') || undefined,
				tag: event.url.searchParams.get('tag') || undefined
			});
			return applySecurityHeaders(
				markdownResponse(formatLlmsIndex(posts), { Vary: 'Accept' }),
				event.url,
				event.request
			);
		}
		const match = /^\/posts\/([a-z0-9-]+)$/.exec(path);
		if (match) {
			const post = await getPostBySlug(match[1], Boolean(event.locals.session));
			if (post) {
				return applySecurityHeaders(
					markdownResponse(formatPostAsMarkdown(post), {
						Vary: post.status === 'published' ? 'Accept' : 'Accept, Cookie',
						'Cache-Control':
							post.status === 'published' ? 'public, max-age=120' : 'private, no-store'
					}),
					event.url,
					event.request
				);
			}
		}
	}

	const response = applySecurityHeaders(await resolve(event), event.url, event.request);

	if (event.request.method === 'GET' || event.request.method === 'HEAD') {
		const path = event.url.pathname;
		if (path === '/') {
			response.headers.set('Vary', 'Accept');
			response.headers.append('Link', '</llms.txt>; rel="alternate"; type="text/markdown"');
		} else if (/^\/posts\/[a-z0-9-]+$/.test(path)) {
			response.headers.set('Vary', 'Accept');
			response.headers.append('Link', `<${path}.md>; rel="alternate"; type="text/markdown"`);
		}
	}

	return response;
};
