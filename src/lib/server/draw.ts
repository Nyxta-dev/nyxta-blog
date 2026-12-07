import type {
	DrawCropRect,
	DrawDrawingItem,
	DrawFolderItem,
	DrawFrameSummary,
	DrawSpace
} from '#lib/drawTypes';

export const DRAW_USER_EMAIL_HEADER = 'x-nyxta-user-email';

export interface DrawConfig {
	internalUrl: string;
	publicUrl: string;
	secret: string;
}

export interface DrawPublicStatus {
	configured: boolean;
	publicUrl: string | null;
}

export type DrawErrorCode =
	| 'not_configured'
	| 'unauthorized'
	| 'no_draw_account'
	| 'team_access_required'
	| 'invalid_folder'
	| 'invalid_crop'
	| 'not_found'
	| 'empty'
	| 'crop_empty'
	| 'corrupt'
	| 'upstream_error';

export type DrawResult<T> =
	| { ok: true; data: T }
	| { ok: false; code: DrawErrorCode; status: number; message: string };

function normalizeHttpUrl(raw: string | undefined): string | null {
	const trimmed = (raw || '').trim().replace(/\/+$/, '');
	if (!trimmed) return null;
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
			return trimmed;
		}
	} catch {}
	return null;
}

export function getDrawConfig(): DrawConfig | null {
	const secret = (process.env.DRAW_INTERNAL_SECRET || '').trim();
	const publicUrl = normalizeHttpUrl(process.env.DRAW_PUBLIC_URL);
	const internalUrl = normalizeHttpUrl(process.env.DRAW_INTERNAL_URL) ?? publicUrl;
	if (!secret || !internalUrl || !publicUrl) {
		return null;
	}
	return { internalUrl, publicUrl, secret };
}

export function getDrawPublicStatus(): DrawPublicStatus {
	const cfg = getDrawConfig();
	return {
		configured: cfg !== null,
		publicUrl: cfg?.publicUrl ?? null
	};
}

export function isValidDrawingId(id: string): boolean {
	return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function drawHeaders(secret: string, userEmail: string, extra: Record<string, string> = {}): Record<string, string> {
	return {
		Authorization: `Bearer ${secret}`,
		[DRAW_USER_EMAIL_HEADER]: userEmail.trim().toLowerCase(),
		'User-Agent': 'nyxta-blog-cms',
		...extra
	};
}

async function mapErrorResponse(res: Response): Promise<DrawResult<never>> {
	let payload: { error?: string } | null = null;
	try {
		payload = (await res.json()) as { error?: string };
	} catch {}

	const errCode = payload?.error || '';
	if (res.status === 401) {
		return {
			ok: false,
			code: 'unauthorized',
			status: 502,
			message: 'Authentifizierung mit Draw fehlgeschlagen.'
		};
	}
	if (res.status === 403 && errCode === 'no_draw_account') {
		return {
			ok: false,
			code: 'no_draw_account',
			status: 403,
			message: 'Für dieses Konto existiert kein Zugang in Draw.'
		};
	}
	if (res.status === 403 && errCode === 'team_access_required') {
		return {
			ok: false,
			code: 'team_access_required',
			status: 403,
			message: 'Für dieses Konto ist der Team-Space in Draw nicht freigeschaltet.'
		};
	}
	if (res.status === 400 && errCode === 'invalid_folder') {
		return {
			ok: false,
			code: 'invalid_folder',
			status: 400,
			message: 'Der ausgewählte Ordner existiert in diesem Space nicht.'
		};
	}
	if (res.status === 400 && errCode === 'invalid_crop') {
		return {
			ok: false,
			code: 'invalid_crop',
			status: 400,
			message: 'Der ausgewählte Ausschnitt ist ungültig.'
		};
	}
	if (res.status === 404) {
		return {
			ok: false,
			code: 'not_found',
			status: 404,
			message: 'Das Quell-Drawing ist in Draw nicht mehr verfügbar.'
		};
	}
	if (res.status === 422 && errCode === 'drawing_empty') {
		return {
			ok: false,
			code: 'empty',
			status: 422,
			message: 'Das Drawing ist noch leer. Zeichne mindestens ein Element, bevor du es übernimmst.'
		};
	}
	if (res.status === 422 && errCode === 'crop_empty') {
		return {
			ok: false,
			code: 'crop_empty',
			status: 422,
			message: 'Im ausgewählten Ausschnitt liegen keine Elemente. Wähle einen anderen Bereich.'
		};
	}
	if (res.status === 422 && errCode === 'drawing_corrupt') {
		return {
			ok: false,
			code: 'corrupt',
			status: 422,
			message: 'Das Drawing konnte nicht gelesen werden.'
		};
	}
	return {
		ok: false,
		code: 'upstream_error',
		status: 502,
		message: `Draw antwortete mit Status ${res.status}.`
	};
}

export interface DrawListData {
	canAccessTeam: boolean;
	drawings: DrawDrawingItem[];
	folders: DrawFolderItem[];
}

export async function listDrawDrawings(
	userEmail: string,
	options: {
		space?: DrawSpace;
		q?: string;
		fetchImpl?: typeof fetch;
		config?: DrawConfig | null;
	} = {}
): Promise<DrawResult<DrawListData>> {
	const cfg = options.config !== undefined ? options.config : getDrawConfig();
	if (!cfg) {
		return {
			ok: false,
			code: 'not_configured',
			status: 503,
			message: 'Draw-Integration ist nicht konfiguriert.'
		};
	}

	const params = new URLSearchParams();
	if (options.space === 'private' || options.space === 'team') {
		params.set('space', options.space);
	}
	if (options.q?.trim()) {
		params.set('q', options.q.trim());
	}
	const qs = params.toString();
	const url = `${cfg.internalUrl}/api/internal/blog/drawings${qs ? `?${qs}` : ''}`;
	const fetchImpl = options.fetchImpl ?? fetch;

	try {
		const res = await fetchImpl(url, {
			method: 'GET',
			headers: drawHeaders(cfg.secret, userEmail),
			redirect: 'error',
			signal: AbortSignal.timeout(12_000)
		});
		if (!res.ok) return mapErrorResponse(res);
		const body = (await res.json()) as {
			user?: { canAccessTeam?: boolean };
			drawings?: DrawDrawingItem[];
			folders?: DrawFolderItem[];
		};
		return {
			ok: true,
			data: {
				canAccessTeam: Boolean(body.user?.canAccessTeam),
				drawings: Array.isArray(body.drawings) ? body.drawings : [],
				folders: Array.isArray(body.folders) ? body.folders : []
			}
		};
	} catch {
		return {
			ok: false,
			code: 'upstream_error',
			status: 503,
			message: 'Draw ist aktuell nicht erreichbar.'
		};
	}
}

export async function createDrawDrawing(
	userEmail: string,
	input: {
		name: string;
		space?: DrawSpace;
		folderId?: string | null;
	},
	options: {
		fetchImpl?: typeof fetch;
		config?: DrawConfig | null;
	} = {}
): Promise<DrawResult<DrawDrawingItem>> {
	const cfg = options.config !== undefined ? options.config : getDrawConfig();
	if (!cfg) {
		return {
			ok: false,
			code: 'not_configured',
			status: 503,
			message: 'Draw-Integration ist nicht konfiguriert.'
		};
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const url = `${cfg.internalUrl}/api/internal/blog/drawings`;

	try {
		const res = await fetchImpl(url, {
			method: 'POST',
			headers: drawHeaders(cfg.secret, userEmail, { 'Content-Type': 'application/json' }),
			redirect: 'error',
			body: JSON.stringify({
				name: input.name.trim(),
				space: input.space === 'team' ? 'team' : 'private',
				folderId: input.folderId || null
			}),
			signal: AbortSignal.timeout(12_000)
		});
		if (!res.ok) return mapErrorResponse(res);
		const body = (await res.json()) as { drawing?: DrawDrawingItem };
		if (!body.drawing?.id) {
			return {
				ok: false,
				code: 'upstream_error',
				status: 502,
				message: 'Unerwartete Antwort von Draw beim Erstellen.'
			};
		}
		return { ok: true, data: body.drawing };
	} catch {
		return {
			ok: false,
			code: 'upstream_error',
			status: 503,
			message: 'Draw ist aktuell nicht erreichbar.'
		};
	}
}

export interface DrawExportedSvg {
	empty: boolean;
	svgBuffer: Buffer;
	drawingId: string;
	drawingName: string;
	drawingSpace: DrawSpace;
	width: number | null;
	height: number | null;
	originX: number | null;
	originY: number | null;
	sceneWidth: number | null;
	sceneHeight: number | null;
	cropped: boolean;
	frames: DrawFrameSummary[];
}

function parseOptionalNumber(raw: string | null): number | null {
	if (raw === null || raw.trim() === '') return null;
	const n = Number(raw);
	return Number.isFinite(n) ? n : null;
}

function parseFramesHeader(raw: string | null): DrawFrameSummary[] {
	if (!raw) return [];
	try {
		const decoded = JSON.parse(decodeURIComponent(raw)) as unknown;
		if (!Array.isArray(decoded)) return [];
		const out: DrawFrameSummary[] = [];
		for (const item of decoded) {
			if (!item || typeof item !== 'object') continue;
			const rec = item as Record<string, unknown>;
			const id = typeof rec.id === 'string' ? rec.id : '';
			const name = typeof rec.name === 'string' ? rec.name : 'Frame';
			const x = Number(rec.x);
			const y = Number(rec.y);
			const width = Number(rec.width);
			const height = Number(rec.height);
			if (
				id &&
				Number.isFinite(x) &&
				Number.isFinite(y) &&
				Number.isFinite(width) &&
				Number.isFinite(height) &&
				width > 0 &&
				height > 0
			) {
				out.push({ id, name, x, y, width, height });
			}
		}
		return out;
	} catch {
		return [];
	}
}

/**
 * Fallback SVG viewBox cropper used only if an older Nyxcalidraw deployment
 * ignores crop query parameters (i.e. does not respond with X-Drawing-Cropped: 1).
 */
export function cropSvgBufferFallback(
	svgBuffer: Buffer,
	crop: DrawCropRect,
	originX: number | null,
	originY: number | null
): Buffer {
	const text = svgBuffer.toString('utf-8');
	const tagMatch = text.match(/<svg\b[^>]*>/i);
	if (!tagMatch || tagMatch.index === undefined) return svgBuffer;

	const openTag = tagMatch[0];
	const viewBoxMatch = openTag.match(/\bviewBox\s*=\s*"([^"]+)"/i);
	let baseX = 0;
	let baseY = 0;
	if (viewBoxMatch) {
		const nums = viewBoxMatch[1]
			.trim()
			.split(/[\s,]+/)
			.map(Number);
		if (nums.length === 4 && nums.every(Number.isFinite)) {
			baseX = nums[0];
			baseY = nums[1];
		}
	}

	const nextX = Math.round((baseX + (crop.x - (originX ?? 0))) * 100) / 100;
	const nextY = Math.round((baseY + (crop.y - (originY ?? 0))) * 100) / 100;
	const nextW = Math.round(crop.width * 100) / 100;
	const nextH = Math.round(crop.height * 100) / 100;

	let updatedTag = openTag;
	if (/\bviewBox\s*=\s*"[^"]*"/i.test(updatedTag)) {
		updatedTag = updatedTag.replace(
			/\bviewBox\s*=\s*"[^"]*"/i,
			`viewBox="${nextX} ${nextY} ${nextW} ${nextH}"`
		);
	} else {
		updatedTag = updatedTag.replace(
			/<svg\b/i,
			`<svg viewBox="${nextX} ${nextY} ${nextW} ${nextH}"`
		);
	}
	if (/\bwidth\s*=\s*"[^"]*"/i.test(updatedTag)) {
		updatedTag = updatedTag.replace(/\bwidth\s*=\s*"[^"]*"/i, `width="${nextW}"`);
	} else {
		updatedTag = updatedTag.replace(/<svg\b/i, `<svg width="${nextW}"`);
	}
	if (/\bheight\s*=\s*"[^"]*"/i.test(updatedTag)) {
		updatedTag = updatedTag.replace(/\bheight\s*=\s*"[^"]*"/i, `height="${nextH}"`);
	} else {
		updatedTag = updatedTag.replace(/<svg\b/i, `<svg height="${nextH}"`);
	}
	if (!/\boverflow\s*=\s*"[^"]*"/i.test(updatedTag)) {
		updatedTag = updatedTag.replace(/<svg\b/i, `<svg overflow="hidden"`);
	}

	const result =
		text.slice(0, tagMatch.index) +
		updatedTag +
		text.slice(tagMatch.index + openTag.length);
	return Buffer.from(result, 'utf-8');
}

export async function exportDrawDrawingSvg(
	userEmail: string,
	drawingId: string,
	options: {
		preview?: boolean;
		crop?: DrawCropRect | null;
		fetchImpl?: typeof fetch;
		config?: DrawConfig | null;
	} = {}
): Promise<DrawResult<DrawExportedSvg>> {
	const cfg = options.config !== undefined ? options.config : getDrawConfig();
	if (!cfg) {
		return {
			ok: false,
			code: 'not_configured',
			status: 503,
			message: 'Draw-Integration ist nicht konfiguriert.'
		};
	}
	if (!isValidDrawingId(drawingId)) {
		return {
			ok: false,
			code: 'not_found',
			status: 400,
			message: 'Ungültige Drawing-ID.'
		};
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const params = new URLSearchParams();
	if (options.preview) {
		params.set('preview', '1');
	}
	if (options.crop) {
		params.set('cropX', String(options.crop.x));
		params.set('cropY', String(options.crop.y));
		params.set('cropW', String(options.crop.width));
		params.set('cropH', String(options.crop.height));
	}
	const qs = params.toString();
	const url = `${cfg.internalUrl}/api/internal/blog/drawings/${encodeURIComponent(drawingId)}/export${qs ? `?${qs}` : ''}`;

	try {
		const res = await fetchImpl(url, {
			method: 'GET',
			headers: drawHeaders(cfg.secret, userEmail),
			redirect: 'error',
			signal: AbortSignal.timeout(15_000)
		});
		if (res.status === 204 && options.preview) {
			return {
				ok: true,
				data: {
					empty: true,
					svgBuffer: Buffer.alloc(0),
					drawingId,
					drawingName: '',
					drawingSpace: 'private',
					width: null,
					height: null,
					originX: null,
					originY: null,
					sceneWidth: null,
					sceneHeight: null,
					cropped: false,
					frames: []
				}
			};
		}
		if (!res.ok) return mapErrorResponse(res);

		let buf: Buffer = Buffer.from(await res.arrayBuffer());
		const rawName = res.headers.get('x-drawing-name') || '';
		let drawingName = drawingId;
		try {
			drawingName = decodeURIComponent(rawName) || drawingId;
		} catch {
			drawingName = rawName || drawingId;
		}
		const rawSpace = res.headers.get('x-drawing-space');
		const drawingSpace: DrawSpace = rawSpace === 'team' ? 'team' : 'private';
		let width = parseOptionalNumber(res.headers.get('x-drawing-width'));
		let height = parseOptionalNumber(res.headers.get('x-drawing-height'));
		let originX = parseOptionalNumber(res.headers.get('x-drawing-origin-x'));
		let originY = parseOptionalNumber(res.headers.get('x-drawing-origin-y'));
		let sceneWidth = parseOptionalNumber(res.headers.get('x-drawing-scene-width')) ?? width;
		let sceneHeight = parseOptionalNumber(res.headers.get('x-drawing-scene-height')) ?? height;
		const upstreamCropped = res.headers.get('x-drawing-cropped') === '1';
		const frames = parseFramesHeader(res.headers.get('x-drawing-frames'));

		if (options.crop && !upstreamCropped) {
			buf = cropSvgBufferFallback(buf, options.crop, originX, originY);
			width = Math.round(options.crop.width);
			height = Math.round(options.crop.height);
			originX = options.crop.x;
			originY = options.crop.y;
			sceneWidth = options.crop.width;
			sceneHeight = options.crop.height;
		}

		return {
			ok: true,
			data: {
				empty: false,
				svgBuffer: buf,
				drawingId: res.headers.get('x-drawing-id') || drawingId,
				drawingName,
				drawingSpace,
				width: width !== null ? Math.round(width) : null,
				height: height !== null ? Math.round(height) : null,
				originX,
				originY,
				sceneWidth,
				sceneHeight,
				cropped: Boolean(options.crop),
				frames
			}
		};
	} catch {
		return {
			ok: false,
			code: 'upstream_error',
			status: 503,
			message: 'Draw ist aktuell nicht erreichbar.'
		};
	}
}
