export type DrawSpace = 'private' | 'team';

export interface DrawCropRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface DrawFrameSummary {
	id: string;
	name: string;
	x: number;
	y: number;
	width: number;
	height: number;
}

const MAX_CROP_COORD = 1_000_000;
const MAX_CROP_EXTENT = 100_000;

function round2(value: number): number {
	return Math.round(value * 100) / 100;
}

export function normalizeDrawCrop(raw: unknown): DrawCropRect | null {
	let candidate: unknown = raw;
	if (typeof candidate === 'string') {
		try {
			candidate = JSON.parse(candidate);
		} catch {
			return null;
		}
	}
	if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
		return null;
	}
	const rec = candidate as Record<string, unknown>;
	const x = Number(rec.x);
	const y = Number(rec.y);
	const width = Number(rec.width);
	const height = Number(rec.height);
	if (
		!Number.isFinite(x) ||
		!Number.isFinite(y) ||
		!Number.isFinite(width) ||
		!Number.isFinite(height) ||
		Math.abs(x) > MAX_CROP_COORD ||
		Math.abs(y) > MAX_CROP_COORD ||
		width < 1 ||
		height < 1 ||
		width > MAX_CROP_EXTENT ||
		height > MAX_CROP_EXTENT
	) {
		return null;
	}
	return {
		x: round2(x),
		y: round2(y),
		width: round2(width),
		height: round2(height)
	};
}

export interface DrawDrawingItem {
	id: string;
	name: string;
	space: DrawSpace;
	folderId: string | null;
	folderPath: string | null;
	updatedAt: string;
	createdAt: string;
}

export interface DrawFolderItem {
	id: string;
	name: string;
	space: DrawSpace;
	parentId: string | null;
	path: string;
}

export interface DrawUploadMetaClient {
	id: string;
	url: string;
	filename: string;
	source_kind: 'upload' | 'draw_snapshot';
	draw_drawing_id: string | null;
	draw_drawing_name: string | null;
	draw_space: DrawSpace | null;
	draw_exported_at: string | null;
	draw_crop: DrawCropRect | null;
}

export interface DrawSnapshotResponse {
	id: string;
	url: string;
	filename: string;
	drawingId: string;
	drawingName: string;
	drawingSpace: DrawSpace;
	exportedAt: string;
	width: number | null;
	height: number | null;
	crop: DrawCropRect | null;
}

export const DRAW_EMBED_MESSAGES = {
	ready: 'nyxcalidraw:embed:ready',
	flush: 'nyxcalidraw:embed:flush',
	flushed: 'nyxcalidraw:embed:flushed',
	unavailable: 'nyxcalidraw:embed:unavailable'
} as const;
