import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { saveUpload } from '#lib/server/db';
import {
	ALLOWED_DOWNLOAD_EXTENSIONS,
	ALLOWED_IMAGE_MIME,
	extensionForMime,
	mimeTypeForDownloadFilename,
	validateImageBuffer
} from '#lib/server/security';

const MAX_BYTES = 8 * 1024 * 1024;

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');

	const form = await request.formData();
	const file = form.get('file');
	const kind = String(form.get('kind') ?? 'image').trim().toLowerCase();
	if (!(file instanceof File)) {
		error(400, 'Keine Datei übergeben');
	}
	if (file.size === 0 || file.size > MAX_BYTES) {
		error(413, 'Datei darf höchstens 8 MB groß sein');
	}

	const buf = Buffer.from(await file.arrayBuffer());

	if (kind === 'download') {
		const lowerName = file.name.trim().toLowerCase();
		const dot = lowerName.lastIndexOf('.');
		const ext = dot >= 0 ? lowerName.slice(dot) : '';
		if (!ALLOWED_DOWNLOAD_EXTENSIONS.has(ext)) {
			error(415, 'Dateiformat für Vorlagen-Download nicht erlaubt');
		}
		const mime = mimeTypeForDownloadFilename(file.name);
		if (ALLOWED_IMAGE_MIME.has(mime)) {
			const verdict = validateImageBuffer(mime, buf);
			if (!verdict.ok) error(415, verdict.reason);
		}
		const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_') || `vorlage${ext}`;
		const id = await saveUpload(safeName, mime, buf, locals.session.author_handle);
		return json(
			{
				id,
				url: `/uploads/${id}`,
				filename: file.name,
				size: file.size
			},
			{ status: 201 }
		);
	}

	if (!ALLOWED_IMAGE_MIME.has(file.type)) {
		error(415, 'Nur PNG, JPEG, WebP, GIF und SVG sind erlaubt');
	}

	const verdict = validateImageBuffer(file.type, buf);
	if (!verdict.ok) {
		error(415, verdict.reason);
	}

	const canonicalName = `upload${extensionForMime(file.type)}`;
	const id = await saveUpload(canonicalName, file.type, buf, locals.session.author_handle);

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
