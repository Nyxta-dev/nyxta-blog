import type { RequestHandler } from './$types';
import { serveMarkdownPost } from '#lib/server/contentPage';

export const GET: RequestHandler = async ({ params, locals }) =>
	serveMarkdownPost(params.slug, Boolean(locals.session));
