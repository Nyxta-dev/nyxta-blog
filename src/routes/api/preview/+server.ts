import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listAllPosts, listDrawingUploadSummaries } from '#lib/server/db';
import { extractEmbedRefs } from '#lib/server/embeds';
import { estimateReadingMinutes, renderMarkdown } from '#lib/server/markdown';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	let body: { markdown?: string; currentSlug?: string };
	try {
		body = (await request.json()) as { markdown?: string; currentSlug?: string };
	} catch {
		error(400, 'Ungültiges JSON');
	}
	const md = String(body.markdown ?? '');
	const currentSlug =
		typeof body.currentSlug === 'string' && body.currentSlug.trim()
			? body.currentSlug.trim()
			: undefined;
	const hasEmbeds = extractEmbedRefs(md).length > 0;
	const [drawingUploads, embedTargets] = await Promise.all([
		listDrawingUploadSummaries(),
		hasEmbeds ? listAllPosts() : Promise.resolve(undefined)
	]);
	const drawingUploadUrls = new Set(drawingUploads.map((u) => u.url));
	return json({
		html: renderMarkdown(md, {
			drawingUploadUrls,
			embedTargets,
			allowDraftEmbeds: true,
			currentSlug
		}),
		readingMinutes: estimateReadingMinutes(md)
	});
};
