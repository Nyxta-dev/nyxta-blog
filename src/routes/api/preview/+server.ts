import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { estimateReadingMinutes, renderMarkdown } from '#lib/server/markdown';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	let body: { markdown?: string };
	try {
		body = (await request.json()) as { markdown?: string };
	} catch {
		error(400, 'Ungültiges JSON');
	}
	const md = String(body.markdown ?? '');
	return json({
		html: renderMarkdown(md),
		readingMinutes: estimateReadingMinutes(md)
	});
};
