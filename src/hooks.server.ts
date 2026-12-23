import type { Handle } from '@sveltejs/kit/hooks';
import { resolveSession } from '#lib/server/auth';
import { getVisibleContentTypes, listPublishedPosts } from '#lib/server/db';
import { serveMarkdownPost } from '#lib/server/contentPage';
import { compressPublicResponse } from '#lib/server/compression';
import { getDrawPublicStatus } from '#lib/server/draw';
import {
	formatLlmsIndex,
	markdownResponse,
	prefersMarkdown
} from '#lib/server/agentMarkdown';
import { isContentType, typeFromSectionSegment } from '#lib/contentModel';

const SECTION_OVERVIEW_RE = /^\/(posts|glossar|use-cases|regeln|vorlagen|leitfaden)$/;
const SECTION_DETAIL_RE = /^\/(posts|glossar|use-cases|regeln|vorlagen|leitfaden)\/([a-z0-9-]+)$/;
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

function getCanonicalHost(): string | null {
	const raw = (process.env.PUBLIC_SITE_URL || process.env.ORIGIN || '').trim();
	if (!raw) return null;
	try {
		return new URL(raw).hostname.toLowerCase();
	} catch {
		return null;
	}
}

// A section URL negotiates the same item and redirects as its .md endpoint.
async function negotiatedMarkdown(url: URL, signedIn: boolean): Promise<Response | null> {
	const detail = SECTION_DETAIL_RE.exec(url.pathname);
	if (detail) return serveMarkdownPost(detail[2], signedIn, url);

	const section = SECTION_OVERVIEW_RE.exec(url.pathname);
	const sectionType = section && typeFromSectionSegment(section[1]);
	const filter = url.searchParams.get('type')?.trim();
	const type = sectionType || (isContentType(filter) ? filter : undefined);
	const visibleTypes = await getVisibleContentTypes();
	const hidden = type && !visibleTypes.includes(type);
	if (sectionType && hidden && !signedIn) return null;

	const posts = hidden && !sectionType ? [] : await listPublishedPosts({
		type,
		topic: url.searchParams.get('topic') || undefined,
		folder: url.searchParams.get('folder') || undefined,
		tag: url.searchParams.get('tag') || undefined,
		mitre: url.searchParams.get('mitre') || undefined,
		q: url.searchParams.get('q') || undefined
	});
	const types = hidden && sectionType ? [sectionType] : visibleTypes;
	return markdownResponse(
		formatLlmsIndex(posts, undefined, { sectionType: type, visibleTypes: types }),
		hidden && sectionType ? { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } : {}
	);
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

	const { request, url } = event;
	const path = url.pathname;
	const read = request.method === 'GET' || request.method === 'HEAD';
	const detail = SECTION_DETAIL_RE.test(path);
	const negotiable = path === '/' || path === '/suche' || SECTION_OVERVIEW_RE.test(path) || detail;
	const markdown = read && negotiable && prefersMarkdown(request.headers.get('accept'))
		? await negotiatedMarkdown(url, Boolean(event.locals.session))
		: null;
	const response = applySecurityHeaders(markdown ?? await resolve(event), url, request);

	if (read && negotiable) {
		response.headers.append('Vary', 'Accept');
		if (response.status === 200 && response.headers.get('content-type')?.startsWith('text/html')
			&& !response.headers.get('cache-control')?.includes('private')) {
			// A filtered list is not equivalent to the full site index.
			if (path === '/' && !url.search) {
				response.headers.append('Link', '</llms.txt>; rel="alternate"; type="text/markdown"');
			} else if (detail) {
				response.headers.append('Link', `<${path}.md>; rel="alternate"; type="text/markdown"`);
			}
		}
	}

	const publicRoute = negotiable || (path.endsWith('.md') && SECTION_DETAIL_RE.test(path.slice(0, -3)))
		|| /^\/(?:about|kontakt|tabletop-uebung|datenschutz|partnerhinweise|impressum|rss\.xml|sitemap\.xml|llms(?:-full)?\.txt)$/.test(path)
		|| path.startsWith('/uploads/');
	if (publicRoute && !event.locals.session) return compressPublicResponse(request, response);
	return response;
};
