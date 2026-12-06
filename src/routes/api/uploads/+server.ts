import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { saveUpload } from '$lib/server/db';

const ALLOWED_MIME = new Set([
	'image/png',
	'image/jpeg',
	'image/webp',
	'image/gif',
	'image/svg+xml'
]);
const MAX_BYTES = 8 * 1024 * 1024;

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');

	const form = await request.formData();
	const file = form.get('file');
	if (!(file instanceof File)) {
		error(400, 'Keine Bilddatei übergeben');
	}
	if (!ALLOWED_MIME.has(file.type)) {
		error(415, 'Nur PNG, JPEG, WebP, GIF und SVG sind erlaubt');
	}
	if (file.size === 0 || file.size > MAX_BYTES) {
		error(413, 'Datei darf höchstens 8 MB groß sein');
	}

	const buf = Buffer.from(await file.arrayBuffer());
	const id = await saveUpload(file.name, file.type, buf, locals.session.author_handle);

	return json(
		{
			id,
			url: `/uploads/${id}`,
			filename: file.name,
			size: file.size
		},
		{ status: 201 }
	);
};
