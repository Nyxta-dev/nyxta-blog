import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Node } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';
import { checkableText, locateSpot, misspellingAt, rememberSpot, Spelling, wordAt } from './spelling';

const schema = getSchema([StarterKit]);
const text = (value: string, mark?: string) => ({
	type: 'text',
	text: value,
	...(mark ? { marks: [{ type: mark }] } : {})
});
const p = (...content: object[]) => ({ type: 'paragraph', content });
const doc = (...content: object[]) => Node.fromJSON(schema, { type: 'doc', content });

describe('checkableText', () => {
	it('blanks inline code, URLs and line breaks without moving offsets', () => {
		const block = doc(
			p(
				text('Nutze '),
				text('zeek -i', 'code'),
				{ type: 'hardBreak' },
				text('von https://zeek.org/korekt oder nyxta.dev mit '),
				text('korekt', 'bold')
			)
		).firstChild!;
		const result = checkableText(block);
		expect(result).toHaveLength(block.content.size);
		expect(result.split(/\s+/)).toEqual(['Nutze', 'von', 'oder', 'mit', 'korekt']);
		expect(result.indexOf('korekt')).toBe(block.content.size - 6);
	});

	it('skips code blocks', () => {
		const code = { type: 'codeBlock', content: [text('korekt')] };
		expect(checkableText(doc(code).firstChild!)).toBe('');
	});
});

describe('locateSpot', () => {
	it('finds the clicked one of several identical words after an edit above', () => {
		const before = doc(p(text('korekt und korekt')), p(text('korekt und korekt')));
		// Second paragraph, second word
		const spot = rememberSpot(before, 31, 37);
		const after = doc(p(text('Neu')), p(text('korekt und korekt')), p(text('korekt und korekt')));
		const range = locateSpot(after, spot)!;
		expect(range).toEqual({ from: 36, to: 42 });
		expect(after.textBetween(range.from, range.to)).toBe('korekt');
		expect(locateSpot(doc(p(text('korekt und richtig'))), spot)).toBeNull();
	});
});

describe('spelling marks', () => {
	const [plugin] = Spelling.config.addProseMirrorPlugins!.call({
		options: { check: null }
	} as never);

	it('marks every occurrence and keeps marks of untouched words while typing', () => {
		let state = EditorState.create({ doc: doc(p(text('korekt und korekt'))), plugins: [plugin] });
		const finding = (offset: number) => ({ offset, length: 6, suggestions: ['korrekt'] });
		const results = new Map([['korekt und korekt', [finding(0), finding(11)]]]);
		state = state.apply(state.tr.setMeta(plugin, { type: 'results', results }));
		expect(misspellingAt(state, 2)).toMatchObject({ from: 1, to: 7, suggestions: ['korrekt'] });

		state = state.apply(state.tr.insertText('ganz ', 12));
		expect(misspellingAt(state, 18)).toMatchObject({ from: 17, to: 23, word: 'korekt' });

		state = state.apply(state.tr.insertText('rr', 3, 4));
		expect(misspellingAt(state, 2)).toBeNull();
		expect(misspellingAt(state, 19)).not.toBeNull();

		state = state.apply(state.tr.setMeta(plugin, { type: 'ignore', word: 'Korekt' }));
		expect(misspellingAt(state, 19)).toBeNull();
	});

	it('reads the word at the caret', () => {
		expect(wordAt(doc(p(text('Das Lösungs-Muster passt.'))), 8)).toBe('Lösungs-Muster');
	});
});
