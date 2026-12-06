import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getUpload } from '#lib/server/db';

export const GET: RequestHandler = async ({ params }) => {
	const id = params.id.replace(/[^a-zA-Z0-9._-]/g, '');
	if (!id || id !== params.id) {
		error(400, 'Ungültige Datei-ID');
	}
	const upload = await getUpload(id);
	if (!upload) {
		error(404, 'Datei nicht gefunden');
	}

	const headers: Record<string, string> = {
		'Content-Type': upload.mime_type,
		'Cache-Control': 'public, max-age=31536000, immutable',
		'X-Content-Type-Options': 'nosniff',
		'Cross-Origin-Resource-Policy': 'same-origin',
		'Content-Security-Policy':
			upload.mime_type === 'image/svg+xml'
				? "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; sandbox"
				: "default-src 'none'; sandbox"
	};

	return new Response(new Uint8Array(upload.data), { headers });
};
