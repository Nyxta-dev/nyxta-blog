import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	exportUploadsBackup,
	restoreUploadsBackup,
	validateUploadBackupEntry,
	type UploadBackupEntry
} from '#lib/server/db';
import { MAX_BACKUP_RESTORE_ENTRIES } from '#lib/server/security';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const uploads = await exportUploadsBackup();
	return json({
		version: 1,
		exported_at: new Date().toISOString(),
		count: uploads.length,
		uploads
	});
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	let body: { uploads?: unknown };
	try {
		body = (await request.json()) as { uploads?: unknown };
	} catch {
		error(400, 'Ungültiges Backup-JSON');
	}
	if (!Array.isArray(body.uploads)) {
		error(400, 'Feld `uploads` fehlt oder ist kein Array');
	}
	if (body.uploads.length > MAX_BACKUP_RESTORE_ENTRIES) {
		error(413, `Maximal ${MAX_BACKUP_RESTORE_ENTRIES} Uploads pro Wiederherstellung erlaubt`);
	}

	const validated: UploadBackupEntry[] = [];
	for (let i = 0; i < body.uploads.length; i++) {
		const check = validateUploadBackupEntry(body.uploads[i]);
		if (!check.ok) {
			error(400, `Ungültiger Upload-Eintrag #${i + 1}: ${check.reason}`);
		}
		validated.push(check.entry);
	}

	const restoredCount = await restoreUploadsBackup(validated);
	return json({ ok: true, restoredCount });
};
