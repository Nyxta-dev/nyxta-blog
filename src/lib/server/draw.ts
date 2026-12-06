import type { DrawDrawingItem, DrawFolderItem, DrawSpace } from '#lib/drawTypes';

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
	| 'not_found'
	| 'empty'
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
}

export async function exportDrawDrawingSvg(
	userEmail: string,
	drawingId: string,
	options: {
		preview?: boolean;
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
	const qs = options.preview ? '?preview=1' : '';
	const url = `${cfg.internalUrl}/api/internal/blog/drawings/${encodeURIComponent(drawingId)}/export${qs}`;

	try {
		const res = await fetchImpl(url, {
			method: 'GET',
			headers: drawHeaders(cfg.secret, userEmail),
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
					height: null
				}
			};
		}
		if (!res.ok) return mapErrorResponse(res);

		const buf = Buffer.from(await res.arrayBuffer());
		const rawName = res.headers.get('x-drawing-name') || '';
		let drawingName = drawingId;
		try {
			drawingName = decodeURIComponent(rawName) || drawingId;
		} catch {
			drawingName = rawName || drawingId;
		}
		const rawSpace = res.headers.get('x-drawing-space');
		const drawingSpace: DrawSpace = rawSpace === 'team' ? 'team' : 'private';
		const width = Number.parseInt(res.headers.get('x-drawing-width') || '', 10);
		const height = Number.parseInt(res.headers.get('x-drawing-height') || '', 10);

		return {
			ok: true,
			data: {
				empty: false,
				svgBuffer: buf,
				drawingId: res.headers.get('x-drawing-id') || drawingId,
				drawingName,
				drawingSpace,
				width: Number.isFinite(width) ? width : null,
				height: Number.isFinite(height) ? height : null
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
