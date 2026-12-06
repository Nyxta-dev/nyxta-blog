import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { estimateReadingMinutes, renderMarkdown } from '$lib/server/markdown';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const body = (await request.json()) as { markdown?: string };
	const md = String(body.markdown ?? '');
	return json({
		html: renderMarkdown(md),
		readingMinutes: estimateReadingMinutes(md)
	});
};
