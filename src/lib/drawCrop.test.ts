import { describe, expect, it } from 'vitest';
import {
	fitCropToAspect,
	fullLocalCrop,
	isFullLocalCrop,
	localCropToSceneRect,
	parseSvgViewBoxDimensions,
	sceneRectToLocalCrop,
	updateCropForDrag,
	type SceneBox
} from './drawCrop';

const SCENE: SceneBox = {
	originX: -16,
	originY: 4,
	width: 800,
	height: 500
};

describe('drawCrop geometry', () => {
	it('converts between preview-local crop and Excalidraw scene coordinates', () => {
		const full = fullLocalCrop(SCENE);
		expect(isFullLocalCrop(full, SCENE)).toBe(true);
		expect(localCropToSceneRect(full, SCENE)).toBeNull();

		const sub = { x: 100, y: 50, width: 320, height: 180 };
		expect(isFullLocalCrop(sub, SCENE)).toBe(false);
		const sceneRect = localCropToSceneRect(sub, SCENE);
		expect(sceneRect).toEqual({ x: 84, y: 54, width: 320, height: 180 });

		const roundTrip = sceneRectToLocalCrop(sceneRect!, SCENE);
		expect(roundTrip.outOfBounds).toBe(false);
		expect(roundTrip.crop).toEqual(sub);
	});

	it('clamps partially overlapping saved crops and resets completely out-of-bounds crops', () => {
		const partial = sceneRectToLocalCrop(
			{ x: -100, y: 4, width: 284, height: 150 },
			SCENE
		);
		expect(partial.outOfBounds).toBe(false);
		expect(partial.crop).toEqual({ x: 0, y: 0, width: 200, height: 150 });

		const offCanvas = sceneRectToLocalCrop(
			{ x: 5000, y: 5000, width: 200, height: 100 },
			SCENE
		);
		expect(offCanvas.outOfBounds).toBe(true);
		expect(offCanvas.crop).toEqual(fullLocalCrop(SCENE));
	});

	it('moves and resizes freely within scene bounds while honoring minimum size', () => {
		const start = { x: 100, y: 100, width: 200, height: 120 };
		const moved = updateCropForDrag(start, SCENE, 'move', 900, -300, 'free');
		expect(moved).toEqual({ x: 600, y: 0, width: 200, height: 120 });

		const shrunk = updateCropForDrag(start, SCENE, 'se', -500, -500, 'free');
		expect(shrunk.x).toBe(100);
		expect(shrunk.y).toBe(100);
		expect(shrunk.width).toBe(24);
		expect(shrunk.height).toBe(24);

		const nwExpanded = updateCropForDrag(start, SCENE, 'nw', -150, -50, 'free');
		expect(nwExpanded).toEqual({ x: 0, y: 50, width: 300, height: 170 });
	});

	it('maintains locked aspect ratios when fitting, resizing, and drawing', () => {
		const full = fullLocalCrop(SCENE);
		const fit16x9 = fitCropToAspect(full, SCENE, '16:9');
		expect(fit16x9.width / fit16x9.height).toBeCloseTo(16 / 9, 2);
		expect(fit16x9.x).toBeGreaterThanOrEqual(0);
		expect(fit16x9.y).toBeGreaterThanOrEqual(0);
		expect(fit16x9.x + fit16x9.width).toBeLessThanOrEqual(SCENE.width + 0.01);
		expect(fit16x9.y + fit16x9.height).toBeLessThanOrEqual(SCENE.height + 0.01);

		const resized = updateCropForDrag(
			{ x: 100, y: 100, width: 160, height: 90 },
			SCENE,
			'se',
			160,
			40,
			'16:9'
		);
		expect(resized.width / resized.height).toBeCloseTo(16 / 9, 2);
		expect(resized.width).toBeCloseTo(320, 1);

		const drawn = updateCropForDrag(
			full,
			SCENE,
			'draw',
			200,
			180,
			'1:1',
			{ x: 100, y: 100 }
		);
		expect(drawn.width).toBeCloseTo(drawn.height, 1);
		expect(drawn.x).toBe(100);
		expect(drawn.y).toBe(100);
	});

	it('parses SVG viewBox dimensions as fallback', () => {
		expect(
			parseSvgViewBoxDimensions('<svg viewBox="0 0 640.5 360.25" width="640" height="360"></svg>')
		).toEqual({ width: 640.5, height: 360.25 });
		expect(parseSvgViewBoxDimensions('not svg')).toBeNull();
	});
});
