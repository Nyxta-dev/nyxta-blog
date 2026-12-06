import type { Handle } from '@sveltejs/kit/hooks';
import { resolveSession } from '#lib/server/auth';
import { getPostBySlug, listPublishedPosts } from '#lib/server/db';
import {
	formatLlmsIndex,
	formatPostAsMarkdown,
	markdownResponse,
	prefersMarkdown
} from '#lib/server/agentMarkdown';

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.session = await resolveSession(event.cookies);

	// Content negotiation for AI agents and CLI readers sending `Accept: text/markdown`
	if (event.request.method === 'GET' && prefersMarkdown(event.request.headers.get('accept'))) {
		const path = event.url.pathname;
		if (path === '/') {
			const posts = await listPublishedPosts({
				topic: event.url.searchParams.get('topic') || undefined,
				tag: event.url.searchParams.get('tag') || undefined
			});
			return markdownResponse(formatLlmsIndex(posts), { Vary: 'Accept' });
		}
		const match = /^\/posts\/([a-z0-9-]+)$/.exec(path);
		if (match) {
			const post = await getPostBySlug(match[1], Boolean(event.locals.session));
			if (post) {
				return markdownResponse(formatPostAsMarkdown(post), {
					Vary: 'Accept',
					'Cache-Control':
						post.status === 'published' ? 'public, max-age=120' : 'private, no-store'
				});
			}
		}
	}

	const response = await resolve(event);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('X-Frame-Options', 'SAMEORIGIN');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
	response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');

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
