import { describe, expect, it } from 'vitest';
import { latestPeerPosition } from './collabClient';

describe('latestPeerPosition', () => {
	it('uses the caret while writing and the visible passage while reading', () => {
		const states = new Map<number, Record<string, unknown>>([
			[1, { view: { pos: null, time: 10 }, cursor: { anchor: 'a', head: 'caret' } }],
			[2, { view: { pos: 'visible', time: 10 }, cursor: { anchor: 'a', head: 'old caret' } }]
		]);
		expect(latestPeerPosition(states, [1])).toBe('caret');
		expect(latestPeerPosition(states, [2])).toBe('visible');
	});

	it('prefers the most recently active tab and ignores tabs without a position', () => {
		const states = new Map<number, Record<string, unknown>>([
			[1, { view: { pos: 'older tab', time: 10 } }],
			[2, { view: { pos: 'newer tab', time: 20 } }],
			[3, { view: { pos: null, time: 30 }, cursor: null }]
		]);
		expect(latestPeerPosition(states, [1, 2, 3])).toBe('newer tab');
		expect(latestPeerPosition(states, [3, 4])).toBeNull();
	});

	it('survives malformed states and keeps the first tab on equal times', () => {
		const states = new Map<number, Record<string, unknown>>([
			[1, { view: null }],
			[2, { view: 'kaputt', cursor: 5 }],
			[3, { view: { pos: 'first', time: 10 } }],
			[4, { view: { pos: 'second', time: 10 } }]
		]);
		expect(latestPeerPosition(states, [1, 2])).toBeNull();
		expect(latestPeerPosition(states, [1, 2, 3, 4])).toBe('first');
	});
});
