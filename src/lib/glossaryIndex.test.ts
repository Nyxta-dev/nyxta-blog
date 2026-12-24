import { describe, expect, it } from 'vitest';
import { groupGlossary } from './glossaryIndex';

function group(...titles: string[]) {
	const groups = groupGlossary(
		titles.map((title, i) => ({ slug: `eintrag-${i}`, title, url: '', englishName: '', short: '' }))
	);
	return Object.fromEntries(
		groups.filter((g) => g.entries.length > 0).map((g) => [g.letter, g.entries.map((e) => e.title)])
	);
}

describe('groupGlossary', () => {
	it('sorts umlauts with their base letter', () => {
		expect(group('Übertragung', 'Zugriff', 'Ursache', 'Änderung', 'Audit', 'Öffentlicher Schlüssel', 'Ablage', 'Ordner')).toEqual({
			A: ['Ablage', 'Änderung', 'Audit'],
			O: ['Öffentlicher Schlüssel', 'Ordner'],
			U: ['Übertragung', 'Ursache'],
			Z: ['Zugriff']
		});
		expect(group('A\u0308nderung', 'élan')).toEqual({ A: ['A\u0308nderung'], E: ['élan'] });
	});

	it('puts digits, symbols, and other scripts under 0–9', () => {
		expect(group('Zugriff', '802.1X', '2FA', '.NET', 'Ω-Test')).toEqual({
			'0–9': ['.NET', '2FA', '802.1X', 'Ω-Test'],
			Z: ['Zugriff']
		});
	});

	it('sorts abbreviations as words, regardless of case', () => {
		expect(group('SOC', 'Sigma', 'SOAR', 'SIEM', 'Sicherheit', 'edr', 'EDR-Agent')).toEqual({
			E: ['edr', 'EDR-Agent'],
			S: ['Sicherheit', 'SIEM', 'Sigma', 'SOAR', 'SOC']
		});
	});

	it('keeps every letter in order with an id that works as a jump target', () => {
		const groups = groupGlossary([]);
		expect(groups.map((g) => g.letter).join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ0–9');
		expect(groups[0]).toEqual({ letter: 'A', id: 'buchstabe-a', entries: [] });
		expect(groups.at(-1)?.id).toBe('buchstabe-0-9');
	});
});
