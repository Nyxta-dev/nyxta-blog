export type DrawSpace = 'private' | 'team';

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
}

export const DRAW_EMBED_MESSAGES = {
	ready: 'nyxcalidraw:embed:ready',
	flush: 'nyxcalidraw:embed:flush',
	flushed: 'nyxcalidraw:embed:flushed',
	unavailable: 'nyxcalidraw:embed:unavailable'
} as const;
