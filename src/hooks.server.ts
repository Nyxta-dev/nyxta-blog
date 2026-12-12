import type { Handle } from '@sveltejs/kit/hooks';
import { resolveSession } from '#lib/server/auth';
import { getPostBySlug, getVisibleContentTypes, listFolders, listPublishedPosts } from '#lib/server/db';
import { buildFolderBreadcrumb } from '#lib/folders';
import { getDrawPublicStatus } from '#lib/server/draw';
import {
	formatLlmsIndex,
	formatPostAsMarkdown,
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
		const visibleTypes = await getVisibleContentTypes();
		const visibleSet = new Set(visibleTypes);

		if (path === '/' || path === '/suche') {
			const rawType = event.url.searchParams.get('type')?.trim();
			const filterType = rawType && isContentType(rawType) ? rawType : undefined;
			const rawPosts =
				filterType && !visibleSet.has(filterType)
					? []
					: await listPublishedPosts({
							type: filterType,
							topic: event.url.searchParams.get('topic') || undefined,
							folder: event.url.searchParams.get('folder') || undefined,
							tag: event.url.searchParams.get('tag') || undefined,
							mitre: event.url.searchParams.get('mitre') || undefined,
							q: event.url.searchParams.get('q') || undefined
						});
			const posts = rawPosts.filter((p) => visibleSet.has(p.type));
			return applySecurityHeaders(
				markdownResponse(formatLlmsIndex(posts, undefined, { sectionType: filterType, visibleTypes }), {
					Vary: 'Accept'
				}),
				event.url,
				event.request
			);
		}

		const overviewMatch = SECTION_OVERVIEW_RE.exec(path);
		if (overviewMatch) {
			const sectionType = typeFromSectionSegment(overviewMatch[1]);
			if (sectionType && (visibleSet.has(sectionType) || Boolean(event.locals.session))) {
				const posts = await listPublishedPosts({
					type: sectionType,
					topic: event.url.searchParams.get('topic') || undefined,
					folder: event.url.searchParams.get('folder') || undefined,
					tag: event.url.searchParams.get('tag') || undefined,
					mitre: event.url.searchParams.get('mitre') || undefined,
					q: event.url.searchParams.get('q') || undefined
				});
				return applySecurityHeaders(
					markdownResponse(formatLlmsIndex(posts, undefined, { sectionType, visibleTypes }), {
						Vary: 'Accept',
						...(visibleSet.has(sectionType) ? {} : { 'Cache-Control': 'private, no-store' })
					}),
					event.url,
					event.request
				);
			}
		}

		const detailMatch = SECTION_DETAIL_RE.exec(path);
		if (detailMatch) {
			const includeDrafts = Boolean(event.locals.session);
			const [post, folders] = await Promise.all([
				getPostBySlug(detailMatch[2], includeDrafts),
				listFolders()
			]);
			if (post && (visibleSet.has(post.type) || includeDrafts)) {
				const folderPath = buildFolderBreadcrumb(post.folder_id, folders) || null;
				const isPublic = post.status === 'published' && visibleSet.has(post.type);
				return applySecurityHeaders(
					markdownResponse(formatPostAsMarkdown(post, undefined, { folderPath }), {
						Vary: isPublic ? 'Accept' : 'Accept, Cookie',
						'Cache-Control': isPublic ? 'public, max-age=120' : 'private, no-store'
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
		if (path === '/' || SECTION_OVERVIEW_RE.test(path) || path === '/suche') {
			response.headers.set('Vary', 'Accept');
			response.headers.append('Link', '</llms.txt>; rel="alternate"; type="text/markdown"');
		} else if (SECTION_DETAIL_RE.test(path)) {
			response.headers.set('Vary', 'Accept');
			response.headers.append('Link', `<${path}.md>; rel="alternate"; type="text/markdown"`);
		}
	}

	return response;
};
