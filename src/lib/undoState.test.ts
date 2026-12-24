import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { loadWithoutUndo, watchUndoState, type UndoState } from './undoState';

function setup() {
	const doc = new Y.Doc();
	const text = doc.getText('body');
	const manager = new Y.UndoManager(text, { captureTimeout: 0 });
	const states: UndoState[] = [];
	const stop = watchUndoState(manager, (state) => states.push(state));
	return { doc, text, manager, stop, states, latest: () => states.at(-1) };
}

describe('watchUndoState', () => {
	it('offers redo after undo, although the text change itself is reported too early', () => {
		const { text, manager, latest } = setup();
		text.insert(0, 'Sensor');
		expect(latest()).toEqual({ canUndo: true, canRedo: false });

		let redoDuringChange: boolean | null = null;
		text.observe(() => (redoDuringChange = manager.canRedo()));
		manager.undo();
		expect(redoDuringChange).toBe(false);
		expect(latest()).toEqual({ canUndo: false, canRedo: true });

		manager.redo();
		expect(text.toString()).toBe('Sensor');
		expect(latest()).toEqual({ canUndo: true, canRedo: false });
	});

	it('withdraws redo after a new edit and undo after clearing', () => {
		const { text, manager, latest } = setup();
		text.insert(0, 'Sensor');
		manager.undo();
		text.insert(0, 'Zeek');
		expect(latest()).toEqual({ canUndo: true, canRedo: false });

		manager.clear();
		expect(latest()).toEqual({ canUndo: false, canRedo: false });
	});

	it('withdraws undo if someone else already removed the text', () => {
		const { doc, text, manager, latest } = setup();
		text.insert(0, 'Sensor');
		const other = new Y.Doc();
		Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
		other.getText('body').delete(0, 6);
		Y.applyUpdate(doc, Y.encodeStateAsUpdate(other), 'remote');
		expect(latest()).toEqual({ canUndo: true, canRedo: false });

		manager.undo();
		expect(latest()).toEqual({ canUndo: false, canRedo: false });
	});

	it('stops reporting when it is stopped', () => {
		const { text, stop, states } = setup();
		stop();
		const count = states.length;
		text.insert(0, 'Sensor');
		expect(states).toHaveLength(count);
	});
});

describe('loadWithoutUndo', () => {
	function open() {
		const doc = new Y.Doc();
		const text = doc.getText('body');
		const manager = new Y.UndoManager(text);
		loadWithoutUndo(manager, () => {
			text.insert(0, 'Sensor');
			text.insert(6, ' läuft');
		});
		return { doc, text, manager };
	}

	it('keeps the loaded text when undo is pressed right after opening', () => {
		const { text, manager } = open();
		expect(manager.canUndo()).toBe(false);
		manager.undo();
		expect(text.toString()).toBe('Sensor läuft');
	});

	it('undoes only the edits made after loading, even immediate ones', () => {
		const { text, manager } = open();
		text.insert(12, ' stabil');
		manager.undo();
		manager.undo();
		expect(text.toString()).toBe('Sensor läuft');
		manager.redo();
		expect(text.toString()).toBe('Sensor läuft stabil');
	});

	it('gives back loaded text that was deleted by hand', () => {
		const { text, manager } = open();
		text.delete(0, 12);
		manager.undo();
		expect(text.toString()).toBe('Sensor läuft');
	});

	it('still shares the loaded text with others', () => {
		const other = new Y.Doc();
		Y.applyUpdate(other, Y.encodeStateAsUpdate(open().doc));
		expect(other.getText('body').toString()).toBe('Sensor läuft');
	});
});
