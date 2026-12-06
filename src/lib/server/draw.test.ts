import { describe, expect, it, vi } from 'vitest';
import {
	createDrawDrawing,
	cropSvgBufferFallback,
	DRAW_USER_EMAIL_HEADER,
	exportDrawDrawingSvg,
	isValidDrawingId,
	listDrawDrawings,
	type DrawConfig
} from './draw';

const TEST_CFG: DrawConfig = {
	internalUrl: 'http://draw.internal:3000',
	publicUrl: 'https://draw.nyxta.dev',
	secret: 'super-secret-012345678901234567890123456'
};

describe('draw server client', () => {
	it('validates drawing ids strictly', () => {
		expect(isValidDrawingId('abc-123_XYZ')).toBe(true);
		expect(isValidDrawingId('../secret')).toBe(false);
		expect(isValidDrawingId('')).toBe(false);
		expect(isValidDrawingId('id with spaces')).toBe(false);
	});

	it('returns not_configured when Draw config is null', async () => {
		const res = await listDrawDrawings('cedric@nyxta.dev', { config: null });
		expect(res.ok).toBe(false);
		if (!res.ok) expect(res.code).toBe('not_configured');
	});

	it('lists drawings sending Bearer secret and lowercase email header', async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			expect(String(input)).toBe('http://draw.internal:3000/api/internal/blog/drawings?space=private&q=waf');
			const headers = init?.headers as Record<string, string>;
			expect(headers.Authorization).toBe(`Bearer ${TEST_CFG.secret}`);
			expect(headers[DRAW_USER_EMAIL_HEADER]).toBe('cedric@nyxta.dev');
			return Response.json({
				user: { id: 'u1', canAccessTeam: true },
				drawings: [
					{
						id: 'd1',
						name: 'WAF Diagramm',
						space: 'private',
						folderId: null,
						folderPath: null,
						updatedAt: '2026-12-06T12:00:00.000Z',
						createdAt: '2026-12-06T12:00:00.000Z'
					}
				],
				folders: []
			});
		}) as unknown as typeof fetch;

		const res = await listDrawDrawings('Cedric@Nyxta.dev', {
			space: 'private',
			q: 'waf',
			config: TEST_CFG,
			fetchImpl
		});
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.data.canAccessTeam).toBe(true);
			expect(res.data.drawings).toHaveLength(1);
			expect(res.data.drawings[0].name).toBe('WAF Diagramm');
		}
	});

	it('maps 403 no_draw_account and 422 drawing_empty cleanly', async () => {
		const noAccountFetch = vi.fn(async () =>
			Response.json({ error: 'no_draw_account' }, { status: 403 })
		) as unknown as typeof fetch;
		const listRes = await listDrawDrawings('new@nyxta.dev', {
			config: TEST_CFG,
			fetchImpl: noAccountFetch
		});
		expect(listRes.ok).toBe(false);
		if (!listRes.ok) {
			expect(listRes.code).toBe('no_draw_account');
			expect(listRes.status).toBe(403);
		}

		const emptyFetch = vi.fn(async () =>
			Response.json({ error: 'drawing_empty' }, { status: 422 })
		) as unknown as typeof fetch;
		const exportRes = await exportDrawDrawingSvg('cedric@nyxta.dev', 'd-empty', {
			config: TEST_CFG,
			fetchImpl: emptyFetch
		});
		expect(exportRes.ok).toBe(false);
		if (!exportRes.ok) {
			expect(exportRes.code).toBe('empty');
			expect(exportRes.status).toBe(422);
		}
	});

	it('defaults new drawings to private space and parses exported SVG headers', async () => {
		const createFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			expect(JSON.parse(String(init?.body))).toEqual({
				name: 'Architektur',
				space: 'private',
				folderId: null
			});
			return Response.json(
				{
					drawing: {
						id: 'd-new',
						name: 'Architektur',
						space: 'private',
						folderId: null,
						folderPath: null,
						updatedAt: '2026-12-06T12:00:00.000Z',
						createdAt: '2026-12-06T12:00:00.000Z'
					}
				},
				{ status: 201 }
			);
		}) as unknown as typeof fetch;

		const created = await createDrawDrawing('cedric@nyxta.dev', { name: ' Architektur ' }, {
			config: TEST_CFG,
			fetchImpl: createFetch
		});
		expect(created.ok).toBe(true);

		const exportFetch = vi.fn(async () =>
			new Response('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>', {
				status: 200,
				headers: {
					'Content-Type': 'image/svg+xml',
					'X-Drawing-Id': 'd-new',
					'X-Drawing-Name': encodeURIComponent('Netzwerk Übersicht'),
					'X-Drawing-Space': 'team',
					'X-Drawing-Width': '640',
					'X-Drawing-Height': '360'
				}
			})
		) as unknown as typeof fetch;

		const exported = await exportDrawDrawingSvg('cedric@nyxta.dev', 'd-new', {
			config: TEST_CFG,
			fetchImpl: exportFetch
		});
		expect(exported.ok).toBe(true);
		if (exported.ok) {
			expect(exported.data.drawingName).toBe('Netzwerk Übersicht');
			expect(exported.data.drawingSpace).toBe('team');
			expect(exported.data.width).toBe(640);
			expect(exported.data.height).toBe(360);
			expect(exported.data.svgBuffer.toString('utf-8')).toContain('<svg');
		}
	});

	it('sends crop query params, parses scene origin/frame headers, and maps crop_empty', async () => {
		const framesPayload = [
			{ id: 'f1', name: 'Ingress', x: 50, y: 20, width: 300, height: 200 }
		];
		const fetchCropped = vi.fn(async (input: RequestInfo | URL) => {
			expect(String(input)).toBe(
				'http://draw.internal:3000/api/internal/blog/drawings/d-crop/export?cropX=50&cropY=20&cropW=300&cropH=200'
			);
			return new Response(
				'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200" width="300" height="200"></svg>',
				{
					status: 200,
					headers: {
						'Content-Type': 'image/svg+xml',
						'X-Drawing-Id': 'd-crop',
						'X-Drawing-Name': 'Cluster',
						'X-Drawing-Space': 'private',
						'X-Drawing-Width': '300',
						'X-Drawing-Height': '200',
						'X-Drawing-Origin-X': '50',
						'X-Drawing-Origin-Y': '20',
						'X-Drawing-Scene-Width': '300',
						'X-Drawing-Scene-Height': '200',
						'X-Drawing-Cropped': '1',
						'X-Drawing-Frames': encodeURIComponent(JSON.stringify(framesPayload))
					}
				}
			);
		}) as unknown as typeof fetch;

		const res = await exportDrawDrawingSvg('cedric@nyxta.dev', 'd-crop', {
			crop: { x: 50, y: 20, width: 300, height: 200 },
			config: TEST_CFG,
			fetchImpl: fetchCropped
		});
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.data.cropped).toBe(true);
			expect(res.data.originX).toBe(50);
			expect(res.data.originY).toBe(20);
			expect(res.data.frames).toEqual(framesPayload);
		}

		const fetchEmptyCrop = vi.fn(async () =>
			Response.json({ error: 'crop_empty' }, { status: 422 })
		) as unknown as typeof fetch;
		const emptyRes = await exportDrawDrawingSvg('cedric@nyxta.dev', 'd-crop', {
			crop: { x: 900, y: 900, width: 100, height: 100 },
			config: TEST_CFG,
			fetchImpl: fetchEmptyCrop
		});
		expect(emptyRes.ok).toBe(false);
		if (!emptyRes.ok) {
			expect(emptyRes.code).toBe('crop_empty');
			expect(emptyRes.status).toBe(422);
		}
	});

	it('falls back to rewriting SVG viewBox if an older Draw instance ignores crop params', async () => {
		const legacyFetch = vi.fn(async () =>
			new Response(
				'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600"><rect x="100" y="100" width="200" height="150"/></svg>',
				{
					status: 200,
					headers: {
						'Content-Type': 'image/svg+xml',
						'X-Drawing-Id': 'd-legacy',
						'X-Drawing-Name': 'Legacy',
						'X-Drawing-Space': 'private',
						'X-Drawing-Width': '800',
						'X-Drawing-Height': '600'
					}
				}
			)
		) as unknown as typeof fetch;

		const res = await exportDrawDrawingSvg('cedric@nyxta.dev', 'd-legacy', {
			crop: { x: 100, y: 80, width: 250, height: 180 },
			config: TEST_CFG,
			fetchImpl: legacyFetch
		});
		expect(res.ok).toBe(true);
		if (res.ok) {
			const svg = res.data.svgBuffer.toString('utf-8');
			expect(svg).toContain('viewBox="100 80 250 180"');
			expect(svg).toContain('width="250"');
			expect(svg).toContain('height="180"');
			expect(svg).toContain('overflow="hidden"');
			expect(res.data.width).toBe(250);
			expect(res.data.height).toBe(180);
		}

		// Direct helper test with non-zero scene origin
		const shifted = cropSvgBufferFallback(
			Buffer.from('<svg viewBox="0 0 500 400" width="500" height="400"></svg>'),
			{ x: 120, y: 60, width: 200, height: 100 },
			-50,
			-40
		).toString('utf-8');
		expect(shifted).toContain('viewBox="170 100 200 100"');
	});
});
