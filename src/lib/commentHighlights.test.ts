import { describe, expect, it } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { Editor } from '@tiptap/core';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { canLinkQuote, replaceQuoteInEditor } from './commentHighlights';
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

describe('applying a suggestion with a link', () => {
	const NVD = 'https://nvd.nist.gov/vuln/detail/CVE-2021-44228';

	function open(markdown: string) {
		const editor = new Editor({
			element: null,
			extensions: [StarterKit, Markdown],
			content: markdown,
			contentType: 'markdown'
		});
		// Without a browser there is no view, so the editor counts as destroyed and loads no plugins.
		Object.defineProperty(editor, 'isDestroyed', { value: false });
		const { plugins } = editor.extensionManager;
		editor.view.updateState(editor.state.reconfigure({ plugins }));
		return {
			editor,
			apply: (quote: string, replacement = quote, url: string | null = NVD) =>
				replaceQuoteInEditor(editor, quote, replacement, true, url)
		};
	}

	it('links exactly the passage in one step that can be undone', () => {
		const before = 'Die Lücke Log4Shell war kritisch.\n\nLog4j ist betroffen.';
		const { editor, apply } = open(before);
		let steps = 0;
		editor.on('transaction', ({ transaction }) => (steps += Number(transaction.docChanged)));
		expect(apply('Log4Shell')).toBe(true);
		expect(steps).toBe(1);
		expect(editor.getMarkdown()).toBe(before.replace('Log4Shell', `[Log4Shell](${NVD})`));
		editor.commands.undo();
		expect(editor.getMarkdown()).toBe(before);
	});

	it('keeps text and formatting if only the link is new', () => {
		const { editor, apply } = open('Das **ISMS** wird *jährlich*  auditiert.');
		const marks = () => {
			const found: string[] = [];
			editor.state.doc.descendants((node) => {
				if (node.isText) found.push(`${node.text}:${node.marks.map((m) => m.type.name).sort()}`);
			});
			return found;
		};
		const text = editor.state.doc.textContent;
		expect(apply('ISMS wird jährlich auditiert')).toBe(true);
		expect(editor.state.doc.textContent).toBe(text);
		expect(marks()).toEqual([
			'Das :',
			'ISMS:bold,link',
			' wird :link',
			'jährlich:italic,link',
			expect.stringMatching(/^ +auditiert:link$/),
			'.:'
		]);
	});

	it('replaces an existing link, including its title, only for the passage', () => {
		const { editor, apply } = open('Siehe [Log4Shell](https://alt.example.com "Alt") und mehr.');
		expect(apply('Log4Shell')).toBe(true);
		expect(editor.getMarkdown()).toBe(`Siehe [Log4Shell](${NVD}) und mehr.`);
		const part = open('Siehe [die Lücke Log4Shell](https://alt.example.com).');
		expect(part.apply('Log4Shell')).toBe(true);
		expect(part.editor.getMarkdown()).toBe(
			`Siehe [die Lücke](https://alt.example.com) [Log4Shell](${NVD}).`
		);
	});

	it('changes text and link together', () => {
		const { editor, apply } = open('Die **Lücke** war kritisch.');
		expect(apply('Lücke', 'Lücke Log4Shell')).toBe(true);
		expect(editor.getMarkdown()).toContain(`(${NVD})`);
		expect(editor.state.doc.textContent).toBe('Die Lücke Log4Shell war kritisch.');
		editor.commands.undo();
		expect(editor.getMarkdown()).toBe('Die **Lücke** war kritisch.');
	});

	it('survives Markdown with brackets in the address', () => {
		const { editor, apply } = open('Siehe Log4Shell.');
		expect(apply('Log4Shell', 'Log4Shell', 'https://example.com/a)b_(c)')).toBe(true);
		const again = open(editor.getMarkdown()).editor;
		expect(again.state.doc.textContent).toBe('Siehe Log4Shell.');
		expect(again.getMarkdown()).toBe('Siehe [Log4Shell](https://example.com/a%29b_%28c%29).');
	});

	it('changes nothing for unsafe addresses, code or ambiguous passages', () => {
		const text = 'Der `zeek`-Dienst und Zeek. Zeek läuft.';
		const { editor, apply } = open(text);
		for (const url of ['http://example.com/', 'javascript:alert(1)', 'https://a@example.com/', '']) {
			expect(apply('Der', 'Der', url)).toBe(false);
		}
		expect(apply('Der zeek')).toBe(false);
		expect(apply('Zeek')).toBe(false);
		expect(editor.getMarkdown()).toBe(text);
		expect(canLinkQuote(parseEditorDoc('```\nzeek -i eth0\n```'), 'zeek -i')).toBe(false);
	});
});
