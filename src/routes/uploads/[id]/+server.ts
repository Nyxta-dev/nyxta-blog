import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getUpload } from '#lib/server/db';
import { ALLOWED_IMAGE_MIME, isSafeUploadId, normalizeBaseMime } from '#lib/server/security';

export const GET: RequestHandler = async ({ params }) => {
	if (!isSafeUploadId(params.id)) {
		error(400, 'Ungültige Datei-ID');
	}
	const upload = await getUpload(params.id);
	if (!upload) {
		error(404, 'Datei nicht gefunden');
	}

	const cleanMime = upload.mime_type.replace(/[\r\n]/g, '').trim() || 'application/octet-stream';
	const baseMime = normalizeBaseMime(cleanMime);
	const isImage = ALLOWED_IMAGE_MIME.has(baseMime);

	const headers: Record<string, string> = {
		'Content-Type': cleanMime,
		'Cache-Control': 'public, max-age=31536000, immutable',
		'X-Content-Type-Options': 'nosniff',
		'Cross-Origin-Resource-Policy': 'same-origin',
		'Content-Security-Policy':
			baseMime === 'image/svg+xml'
				? "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; sandbox"
				: "default-src 'none'; sandbox"
	};

	if (!isImage) {
		const safeFilename = (upload.filename || upload.id).replace(/[^a-zA-Z0-9._-]/g, '_') || 'download';
		headers['Content-Disposition'] = `attachment; filename="${safeFilename}"`;
	}

	return new Response(new Uint8Array(upload.data), { headers });
};
