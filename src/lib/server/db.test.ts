import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getUpload, isDrawingUploadUrl, listDrawingUploadSummaries, saveUpload, unlinkDrawingUpload } from './db';

describe('db drawing snapshot uploads (local store)', () => {
	const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-db-test-'));
	const tempStore = path.join(tempDir, 'store.json');
	const prevDbUrl = process.env.DATABASE_URL;
	const prevLocalPath = process.env.LOCAL_DATA_PATH;

	afterEach(() => {
		if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
		else process.env.DATABASE_URL = prevDbUrl;
		if (prevLocalPath === undefined) delete process.env.LOCAL_DATA_PATH;
		else process.env.LOCAL_DATA_PATH = prevLocalPath;
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	it('persists drawing metadata, lists snapshots, and keeps source_kind on unlink', async () => {
		delete process.env.DATABASE_URL;
		process.env.LOCAL_DATA_PATH = tempStore;

		const regularId = await saveUpload(
			'photo.png',
			'image/png',
			Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
			'cedric'
		);
		const drawId = await saveUpload(
			'waf.svg',
			'image/svg+xml',
			Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
			'cedric',
			{
				source_kind: 'draw_snapshot',
				draw_drawing_id: 'drawing-123',
				draw_drawing_name: 'WAF Diagramm',
				draw_space: 'private',
				draw_exported_at: '2026-12-06T19:00:00.000Z',
				draw_crop: { x: 100.126, y: -40.5, width: 320, height: 180 }
			}
		);

		expect(await isDrawingUploadUrl(null)).toBe(false);
		expect(await isDrawingUploadUrl('/uploads/../drawing.svg')).toBe(false);
		expect(await isDrawingUploadUrl('/uploads/missing.svg')).toBe(false);
		expect(await isDrawingUploadUrl(`https://example.org/uploads/${drawId}`)).toBe(false);
		expect(await isDrawingUploadUrl(`/uploads/${regularId}`)).toBe(false);
		expect(await isDrawingUploadUrl(`/uploads/${drawId}`)).toBe(true);

		const saved = await getUpload(drawId);
		expect(saved?.source_kind).toBe('draw_snapshot');
		expect(saved?.draw_drawing_id).toBe('drawing-123');
		expect(saved?.draw_drawing_name).toBe('WAF Diagramm');
		expect(saved?.draw_space).toBe('private');
		expect(saved?.draw_crop).toEqual({ x: 100.13, y: -40.5, width: 320, height: 180 });

		const summariesBefore = await listDrawingUploadSummaries();
		expect(summariesBefore.map((s) => s.id)).toEqual([drawId]);
		expect(summariesBefore.map((s) => s.id)).not.toContain(regularId);
		expect(summariesBefore[0]?.draw_crop).toEqual({ x: 100.13, y: -40.5, width: 320, height: 180 });

		const unlinked = await unlinkDrawingUpload(drawId);
		expect(unlinked).toBe(true);

		const afterUnlink = await getUpload(drawId);
		expect(afterUnlink?.source_kind).toBe('draw_snapshot');
		expect(afterUnlink?.draw_drawing_id).toBeNull();
		expect(afterUnlink?.draw_drawing_name).toBeNull();
		expect(afterUnlink?.draw_crop).toBeNull();

		// Still listed as draw_snapshot so public blog framing + dark mode remain intact
		const summariesAfter = await listDrawingUploadSummaries();
		expect(summariesAfter).toHaveLength(1);
		expect(summariesAfter[0]?.draw_drawing_id).toBeNull();
	});
});
