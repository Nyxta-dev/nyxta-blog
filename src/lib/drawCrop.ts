import type { DrawCropRect } from '#lib/drawTypes';

export interface SceneBox {
	originX: number;
	originY: number;
	width: number;
	height: number;
}

/** Crop rectangle in preview-local scene units (0..scene.width, 0..scene.height). */
export interface LocalCropRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export type CropHandle =
	| 'move'
	| 'draw'
	| 'n'
	| 's'
	| 'e'
	| 'w'
	| 'nw'
	| 'ne'
	| 'sw'
	| 'se';

export type AspectPreset = 'free' | '16:9' | '4:3' | '1:1';

export const ASPECT_RATIO_VALUES: Record<AspectPreset, number | null> = {
	free: null,
	'16:9': 16 / 9,
	'4:3': 4 / 3,
	'1:1': 1
};

const MIN_CROP_SCENE_UNITS = 24;

function clamp(value: number, min: number, max: number): number {
	if (max < min) return min;
	return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
	return Math.round(value * 100) / 100;
}

export function fullLocalCrop(scene: SceneBox): LocalCropRect {
	return { x: 0, y: 0, width: scene.width, height: scene.height };
}

export function isFullLocalCrop(crop: LocalCropRect, scene: SceneBox): boolean {
	if (scene.width <= 0 || scene.height <= 0) return true;
	const epsX = Math.max(1, scene.width * 0.005);
	const epsY = Math.max(1, scene.height * 0.005);
	return (
		crop.x <= epsX &&
		crop.y <= epsY &&
		crop.width >= scene.width - epsX * 2 &&
		crop.height >= scene.height - epsY * 2
	);
}

export function localCropToSceneRect(
	crop: LocalCropRect,
	scene: SceneBox
): DrawCropRect | null {
	if (isFullLocalCrop(crop, scene)) return null;
	const x = round2(scene.originX + crop.x);
	const y = round2(scene.originY + crop.y);
	const width = round2(Math.max(1, crop.width));
	const height = round2(Math.max(1, crop.height));
	return { x, y, width, height };
}

export function sceneRectToLocalCrop(
	rect: DrawCropRect,
	scene: SceneBox
): { crop: LocalCropRect; outOfBounds: boolean } {
	const x1 = clamp(rect.x - scene.originX, 0, scene.width);
	const y1 = clamp(rect.y - scene.originY, 0, scene.height);
	const x2 = clamp(rect.x + rect.width - scene.originX, 0, scene.width);
	const y2 = clamp(rect.y + rect.height - scene.originY, 0, scene.height);
	const minUseful = Math.min(8, scene.width, scene.height);
	if (x2 - x1 < minUseful || y2 - y1 < minUseful) {
		return { crop: fullLocalCrop(scene), outOfBounds: true };
	}
	return {
		crop: {
			x: round2(x1),
			y: round2(y1),
			width: round2(x2 - x1),
			height: round2(y2 - y1)
		},
		outOfBounds: false
	};
}

export function fitCropToAspect(
	current: LocalCropRect,
	scene: SceneBox,
	aspect: AspectPreset
): LocalCropRect {
	const ratio = ASPECT_RATIO_VALUES[aspect];
	if (!ratio) return current;

	const cx = current.x + current.width / 2;
	const cy = current.y + current.height / 2;

	let width = current.width;
	let height = width / ratio;
	if (height > current.height) {
		height = current.height;
		width = height * ratio;
	}
	// If the resulting box would be tiny while the scene is larger, expand up to scene bounds
	const minTarget = Math.min(MIN_CROP_SCENE_UNITS, scene.width, scene.height);
	if (width < minTarget || height < minTarget) {
		if (scene.width / scene.height >= ratio) {
			height = scene.height;
			width = height * ratio;
		} else {
			width = scene.width;
			height = width / ratio;
		}
	}
	// Ensure it fits within scene
	if (width > scene.width) {
		width = scene.width;
		height = width / ratio;
	}
	if (height > scene.height) {
		height = scene.height;
		width = height * ratio;
	}

	const x = clamp(cx - width / 2, 0, scene.width - width);
	const y = clamp(cy - height / 2, 0, scene.height - height);
	return {
		x: round2(x),
		y: round2(y),
		width: round2(width),
		height: round2(height)
	};
}

export function updateCropForDrag(
	start: LocalCropRect,
	scene: SceneBox,
	handle: CropHandle,
	dx: number,
	dy: number,
	aspect: AspectPreset,
	drawAnchor?: { x: number; y: number }
): LocalCropRect {
	const minW = Math.min(MIN_CROP_SCENE_UNITS, scene.width);
	const minH = Math.min(MIN_CROP_SCENE_UNITS, scene.height);
	const ratio = ASPECT_RATIO_VALUES[aspect];

	if (handle === 'move') {
		return {
			x: round2(clamp(start.x + dx, 0, scene.width - start.width)),
			y: round2(clamp(start.y + dy, 0, scene.height - start.height)),
			width: start.width,
			height: start.height
		};
	}

	if (handle === 'draw' && drawAnchor) {
		const ax = clamp(drawAnchor.x, 0, scene.width);
		const ay = clamp(drawAnchor.y, 0, scene.height);
		const cx = clamp(ax + dx, 0, scene.width);
		const cy = clamp(ay + dy, 0, scene.height);

		if (!ratio) {
			const x1 = Math.min(ax, cx);
			const y1 = Math.min(ay, cy);
			const x2 = Math.max(ax, cx);
			const y2 = Math.max(ay, cy);
			const width = Math.max(minW, x2 - x1);
			const height = Math.max(minH, y2 - y1);
			const x = cx < ax ? clamp(ax - width, 0, scene.width - width) : clamp(ax, 0, scene.width - width);
			const y = cy < ay ? clamp(ay - height, 0, scene.height - height) : clamp(ay, 0, scene.height - height);
			return { x: round2(x), y: round2(y), width: round2(width), height: round2(height) };
		}

		const dirX = cx >= ax ? 1 : -1;
		const dirY = cy >= ay ? 1 : -1;
		const maxAvailW = dirX > 0 ? scene.width - ax : ax;
		const maxAvailH = dirY > 0 ? scene.height - ay : ay;
		const maxW = Math.min(maxAvailW, maxAvailH * ratio);
		if (maxW < 1) return start;
		const desiredW = Math.max(Math.abs(cx - ax), Math.abs(cy - ay) * ratio);
		const minAspectW = Math.min(maxW, Math.max(minW, minH * ratio));
		const width = clamp(desiredW, minAspectW, maxW);
		const height = width / ratio;
		const x = dirX > 0 ? ax : ax - width;
		const y = dirY > 0 ? ay : ay - height;
		return {
			x: round2(clamp(x, 0, scene.width - width)),
			y: round2(clamp(y, 0, scene.height - height)),
			width: round2(width),
			height: round2(height)
		};
	}

	// Free-aspect edge & corner resize
	if (!ratio) {
		let left = start.x;
		let top = start.y;
		let right = start.x + start.width;
		let bottom = start.y + start.height;

		if (handle.includes('w')) {
			left = clamp(start.x + dx, 0, right - minW);
		}
		if (handle.includes('e')) {
			right = clamp(start.x + start.width + dx, left + minW, scene.width);
		}
		if (handle.includes('n')) {
			top = clamp(start.y + dy, 0, bottom - minH);
		}
		if (handle.includes('s')) {
			bottom = clamp(start.y + start.height + dy, top + minH, scene.height);
		}
		return {
			x: round2(left),
			y: round2(top),
			width: round2(right - left),
			height: round2(bottom - top)
		};
	}

	// Locked-aspect corner resize: anchor opposite corner
	if (handle === 'nw' || handle === 'ne' || handle === 'sw' || handle === 'se') {
		const fromLeft = handle.includes('w');
		const fromTop = handle.includes('n');
		const anchorX = fromLeft ? start.x + start.width : start.x;
		const anchorY = fromTop ? start.y + start.height : start.y;
		const maxAvailW = fromLeft ? anchorX : scene.width - anchorX;
		const maxAvailH = fromTop ? anchorY : scene.height - anchorY;
		const maxW = Math.min(maxAvailW, maxAvailH * ratio);
		const minAspectW = Math.min(maxW, Math.max(minW, minH * ratio));

		const candW = fromLeft ? start.width - dx : start.width + dx;
		const candH = fromTop ? start.height - dy : start.height + dy;
		const candWFromH = candH * ratio;
		const desiredW =
			Math.abs(candW - start.width) >= Math.abs(candWFromH - start.width) ? candW : candWFromH;
		const width = clamp(desiredW, minAspectW, maxW);
		const height = width / ratio;

		return {
			x: round2(fromLeft ? anchorX - width : anchorX),
			y: round2(fromTop ? anchorY - height : anchorY),
			width: round2(width),
			height: round2(height)
		};
	}

	// Locked-aspect edge resize: anchor opposite edge midpoint
	const centerX = start.x + start.width / 2;
	const centerY = start.y + start.height / 2;
	if (handle === 'e' || handle === 'w') {
		const fromLeft = handle === 'w';
		const anchorX = fromLeft ? start.x + start.width : start.x;
		const maxAvailW = fromLeft ? anchorX : scene.width - anchorX;
		const maxHalfH = Math.min(centerY, scene.height - centerY);
		const maxW = Math.min(maxAvailW, maxHalfH * 2 * ratio);
		const minAspectW = Math.min(maxW, Math.max(minW, minH * ratio));
		const candW = fromLeft ? start.width - dx : start.width + dx;
		const width = clamp(candW, minAspectW, maxW);
		const height = width / ratio;
		return {
			x: round2(fromLeft ? anchorX - width : anchorX),
			y: round2(clamp(centerY - height / 2, 0, scene.height - height)),
			width: round2(width),
			height: round2(height)
		};
	}

	// handle === 'n' || handle === 's'
	const fromTop = handle === 'n';
	const anchorY = fromTop ? start.y + start.height : start.y;
	const maxAvailH = fromTop ? anchorY : scene.height - anchorY;
	const maxHalfW = Math.min(centerX, scene.width - centerX);
	const maxH = Math.min(maxAvailH, (maxHalfW * 2) / ratio);
	const minAspectH = Math.min(maxH, Math.max(minH, minW / ratio));
	const candH = fromTop ? start.height - dy : start.height + dy;
	const height = clamp(candH, minAspectH, maxH);
	const width = height * ratio;
	return {
		x: round2(clamp(centerX - width / 2, 0, scene.width - width)),
		y: round2(fromTop ? anchorY - height : anchorY),
		width: round2(width),
		height: round2(height)
	};
}

export function parseSvgViewBoxDimensions(
	svgText: string
): { width: number; height: number } | null {
	const tagMatch = svgText.match(/<svg\b[^>]*>/i);
	if (!tagMatch) return null;
	const openTag = tagMatch[0];
	const vb = openTag.match(/\bviewBox\s*=\s*"([^"]+)"/i);
	if (vb) {
		const nums = vb[1]
			.trim()
			.split(/[\s,]+/)
			.map(Number);
		if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
			return { width: nums[2], height: nums[3] };
		}
	}
	const w = openTag.match(/\bwidth\s*=\s*"([0-9.]+)/i);
	const h = openTag.match(/\bheight\s*=\s*"([0-9.]+)/i);
	if (w && h) {
		const width = Number(w[1]);
		const height = Number(h[1]);
		if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
			return { width, height };
		}
	}
	return null;
}
