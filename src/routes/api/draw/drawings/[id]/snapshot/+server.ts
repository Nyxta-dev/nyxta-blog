import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { saveUpload } from '#lib/server/db';
import { exportDrawDrawingSvg, isValidDrawingId } from '#lib/server/draw';
import { validateImageBuffer } from '#lib/server/security';
import { slugify } from '#lib/slug';

const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024;

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	if (!isValidDrawingId(params.id)) error(400, 'Ungültige Drawing-ID');

	const result = await exportDrawDrawingSvg(locals.session.author_email, params.id);
	if (!result.ok) {
		return json({ error: result.code, message: result.message }, { status: result.status });
	}

	const { svgBuffer, drawingId, drawingName, drawingSpace, width, height } = result.data;
	if (svgBuffer.length === 0 || svgBuffer.length > MAX_SNAPSHOT_BYTES) {
		return json(
			{ error: 'too_large', message: 'Der Drawing-Snapshot überschreitet das Limit von 8 MB.' },
			{ status: 413 }
		);
	}

	const verdict = validateImageBuffer('image/svg+xml', svgBuffer);
	if (!verdict.ok) {
		return json({ error: 'invalid_svg', message: verdict.reason }, { status: 422 });
	}

	const safeSlug = slugify(drawingName) || 'drawing';
	const filename = `${safeSlug}.svg`;
	const exportedAt = new Date().toISOString();
	const id = await saveUpload(filename, 'image/svg+xml', svgBuffer, locals.session.author_handle, {
		source_kind: 'draw_snapshot',
		draw_drawing_id: drawingId,
		draw_drawing_name: drawingName,
		draw_space: drawingSpace,
		draw_exported_at: exportedAt
	});

	return json(
		{
			id,
			url: `/uploads/${id}`,
			filename,
			drawingId,
			drawingName,
			drawingSpace,
			exportedAt,
			width,
			height
		},
		{ status: 201 }
	);
};
