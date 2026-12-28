import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listAllPosts, listDrawingUploadSummaries } from '#lib/server/db';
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
	const [drawingUploads, allPosts] = await Promise.all([
		listDrawingUploadSummaries(),
		listAllPosts()
	]);
	const drawingUploadUrls = new Set(drawingUploads.map((u) => u.url));
	return json({
		html: renderMarkdown(md, {
			drawingUploadUrls,
			embedTargets: allPosts,
			allowDraftEmbeds: true
		}),
		readingMinutes: estimateReadingMinutes(md)
	});
};
