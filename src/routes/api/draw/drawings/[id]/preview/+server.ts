import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exportDrawDrawingSvg, isValidDrawingId } from '#lib/server/draw';
import { validateImageBuffer } from '#lib/server/security';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	if (!isValidDrawingId(params.id)) error(400, 'Ungültige Drawing-ID');

	const result = await exportDrawDrawingSvg(locals.session.author_email, params.id, {
		preview: true
	});
	if (!result.ok) {
		error(result.status, result.message);
	}
	if (result.data.empty) {
		return new Response(null, {
			status: 204,
			headers: { 'Cache-Control': 'private, no-store' }
		});
	}

	const verdict = validateImageBuffer('image/svg+xml', result.data.svgBuffer);
	if (!verdict.ok) {
		error(422, verdict.reason);
	}

	return new Response(new Uint8Array(result.data.svgBuffer), {
		status: 200,
		headers: {
			'Content-Type': 'image/svg+xml; charset=utf-8',
			'Cache-Control': 'private, no-store',
			'X-Content-Type-Options': 'nosniff',
			'Cross-Origin-Resource-Policy': 'same-origin',
			'Content-Security-Policy':
				"default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; sandbox"
		}
	});
};
