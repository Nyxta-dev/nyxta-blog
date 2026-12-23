import { describe, expect, it } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { replaceQuoteInEditor } from './commentHighlights';
import { parseEditorDoc } from './server/commentQuotes';

function apply(text: string, exactlyOnce: boolean) {
	let state = EditorState.create({ doc: parseEditorDoc(text) });
	const editor = {
		get state() {
			return state;
		},
		view: { dispatch: (tr: EditorState['tr']) => (state = state.apply(tr)) }
	} as unknown as Editor;
	const replaced = replaceQuoteInEditor(editor, 'Der Sensor', 'Zeek', exactlyOnce);
	return { replaced, text: state.doc.textContent };
}

describe('replacing the passage of a comment', () => {
	it('replaces the only exact match, whatever else is spelled differently', () => {
		expect(apply('Der Sensor läuft. Später meldet der Sensor.', true)).toEqual({
			replaced: true,
			text: 'Zeek läuft. Später meldet der Sensor.'
		});
	});

	it('replaces nothing if another passage could be meant', () => {
		for (const text of [
			'Der Fühler läuft. Später meldet der Sensor.',
			'Der Sensor ist neu. Der Sensor läuft.',
			'Der Fühler läuft.'
		]) {
			expect(apply(text, true)).toEqual({ replaced: false, text });
		}
	});

	it('still replaces the first match for spell check findings', () => {
		expect(apply('Der Sensor ist neu. Der Sensor läuft.', false).text).toBe(
			'Zeek ist neu. Der Sensor läuft.'
		);
	});
});
