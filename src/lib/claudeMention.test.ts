import { EditorState, TextSelection } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';
import {
	asksForSearch,
	completedMention,
	hasMentionInText,
	mentionTask,
	passageProblem,
	sentenceBefore
} from './claudeMention';
import { parseEditorDoc } from './server/commentQuotes';

describe('mentionTask', () => {
	it('reads the instruction only behind a leading mention', () => {
		expect(mentionTask('@claude kürzer')).toBe('kürzer');
		expect(mentionTask('  @Claude: bitte\nkürzer ')).toBe('bitte\nkürzer');
		for (const text of ['@claude', '@claude  ', '@claudette kürzer', 'claude kürzer', 'Frag @claude mal']) {
			expect(mentionTask(text)).toBeNull();
		}
	});
});

describe('asksForSearch', () => {
	it('is true only if the instruction asks for a link, a source or a search', () => {
		for (const task of [
			'Link raussuchen und einfügen',
			'Such bitte eine passende Quelle',
			'bitte verlinken',
			'NVD-Link ergänzen',
			'Links zum Hersteller ergänzen',
			'Primärquelle?',
			'Belege die Aussage',
			'recherchiere das',
			'nicht kürzen, sondern Quelle ergänzen',
			'Entferne die alte Quelle und suche eine neue'
		]) {
			expect(asksForSearch(task), task).toBe(true);
		}
	});

	it('ignores similar words and refusals', () => {
		for (const task of [
			'kürzer formulieren',
			'Versuche es einfacher',
			'Untersuchung statt Besuch',
			'das Bild links ausrichten',
			'die linke Spalte erklären',
			'Quellcode erwähnen',
			'Datenquelle klein schreiben',
			'IP-Adresse ergänzen',
			'ein flinker Satz',
			'umformulieren, aber ohne Link',
			'keine weitere Quelle nennen',
			'bitte nicht verlinken',
			'Link entfernen',
			'Streiche die Quelle'
		]) {
			expect(asksForSearch(task), task).toBe(false);
		}
	});
});

describe('hasMentionInText', () => {
	it('finds leftover instructions, but not code, addresses or links', () => {
		expect(hasMentionInText('Ein Satz. @claude kürzer')).toBe(true);
		expect(hasMentionInText('- Punkt\n- @claude kürzer')).toBe(true);
		expect(hasMentionInText('@claude: kürzer')).toBe(true);
		expect(hasMentionInText('@claude,kürzer')).toBe(true);
		for (const text of [
			'Mail an x@claude.ai bitte',
			'`@claude kürzer`',
			'```\n@claude kürzer\n```',
			'[Profil](https://example.com/@claude) lesen',
			'Nur @claude\n\nNächster Absatz'
		]) {
			expect(hasMentionInText(text)).toBe(false);
		}
	});
});

describe('completedMention', () => {
	/** Types a space at the end of the document's first text block. */
	function typeSpace(markdown: string) {
		const doc = parseEditorDoc(markdown);
		const state = EditorState.create({ doc, selection: TextSelection.atEnd(doc) });
		const { from } = state.selection;
		const start = completedMention(state, from, ' ');
		return start === null ? null : doc.textBetween(start, from);
	}

	it('fires at the start of a line or after a space', () => {
		expect(typeSpace('Ein Satz. @claude')).toBe('@claude');
		expect(typeSpace('@Claude')).toBe('@Claude');
		expect(typeSpace('@claude:')).toBe('@claude:');
		expect(typeSpace('Zeile  \n@claude')).toBe('@claude');
	});

	it('ignores addresses, words, code and links', () => {
		for (const text of [
			'x@claude',
			'(@claude',
			'@claudia',
			'`@claude`',
			'```\n@claude\n```',
			'[@claude](https://example.com)',
			'@claude kürzer'
		]) {
			expect(typeSpace(text)).toBeNull();
		}
	});
});

describe('the passage of a task', () => {
	const before = (markdown: string) => {
		const doc = parseEditorDoc(markdown);
		return sentenceBefore(doc, TextSelection.atEnd(doc).from);
	};

	it('is the last sentence, also with abbreviations, dates and addresses', () => {
		expect(before('Erster Satz. Zweiter Satz.')).toBe('Zweiter Satz.');
		expect(before('Los. Wir sehen z. B. Angriffe auf 10.0.0.1 und mehr.')).toBe(
			'Wir sehen z. B. Angriffe auf 10.0.0.1 und mehr.'
		);
		expect(before('Los. Am 1. Januar geht es los.')).toBe('Am 1. Januar geht es los.');
	});

	it('comes from an earlier paragraph at the start of a line, but never from code', () => {
		const doc = parseEditorDoc('Erster Absatz.\n\n```\necho\n```\n\nX');
		expect(sentenceBefore(doc, doc.content.size - 2)).toBe('Erster Absatz.');
	});

	it('explains passages that no suggestion could replace', () => {
		const doc = parseEditorDoc('Ein Test und ein Test.\n\nZweiter Absatz.');
		expect(passageProblem(doc, 'Ein Test')).toBe('');
		expect(passageProblem(doc, '')).toContain('kein Text');
		expect(passageProblem(doc, 'Test')).toContain('mehrmals');
		expect(passageProblem(doc, 'Test. Zweiter')).toContain('mehrere Absätze');
		expect(passageProblem(doc, 'x'.repeat(281))).toContain('zu lang');
	});
});
