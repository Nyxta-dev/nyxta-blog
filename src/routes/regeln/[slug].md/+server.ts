import type { RequestHandler } from './$types';
import { serveMarkdownPost } from '#lib/server/contentPage';

export const GET: RequestHandler = ({ params, locals, url }) =>
	serveMarkdownPost(params.slug, Boolean(locals.session), url);
