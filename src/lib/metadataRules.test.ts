import { describe, expect, it } from 'vitest';
import {
	countSentences,
	excerptHints,
	findSameTag,
	relatedProblem,
	slugHints,
	titleHints
} from './metadataRules';

describe('slugHints', () => {
	it('accepts slugs that follow the rules', () => {
		for (const slug of ['siem-einfuehrung', 'cve-2026-1234-nemesis', 'windows-server-2022', 'nis-2']) {
			expect(slugHints(slug, 'beitrag'), slug).toEqual([]);
		}
		expect(slugHints('siem', 'glossar')).toEqual([]);
	});

	it('names what is wrong', () => {
		const hint = (slug: string) => slugHints(slug, 'beitrag').join(' ');
		expect(hint('neuer-entwurf')).toContain('Platzhalter');
		expect(hint('neuer-entwurf-2')).toContain('Platzhalter');
		expect(hint('siem')).toContain('zwei Wörter');
		expect(hint('was-ist-ein-siem')).toContain('was, ist, ein');
		expect(hint('a1-b2-c3-d4-e5-f6-g7')).toContain('6 Wörter');
		expect(hint(`siem-${'x'.repeat(60)}`)).toContain('60 Zeichen');
		expect(hint('patchday-2026-12-08')).toContain('Datum');
	});
});

describe('titleHints', () => {
	it('accepts factual titles and names what is wrong', () => {
		expect(titleHints('Eigene WAF mit CrowdSec hinter einem Hetzner-Proxy')).toEqual([]);
		expect(titleHints('')).toEqual([]);
		expect(titleHints('Neuer Entwurf').join()).toContain('Platzhalter');
		expect(titleHints('x'.repeat(81)).join()).toContain('80 Zeichen');
		expect(titleHints('Dieser Trick stoppt jeden Angriff!').join()).toContain('Sachlich');
	});
});

describe('excerptHints', () => {
	it('accepts one or two sentences of 120 to 220 characters', () => {
		expect(excerptHints('')).toEqual([]);
		expect(excerptHints('x'.repeat(120))).toEqual([]);
		expect(excerptHints('x'.repeat(220))).toEqual([]);
	});

	it('names what is wrong', () => {
		expect(excerptHints('x'.repeat(119)).join()).toContain('Mindestens 120 Zeichen');
		expect(excerptHints('x'.repeat(221)).join()).toContain('Höchstens 220 Zeichen');
		expect(excerptHints(`Eins ist da. Zwei auch. ${'x'.repeat(100)}. Drei.`).join()).toContain('Sätze');
	});

	it('does not take abbreviations, versions, domains and dates for sentence ends', () => {
		expect(
			countSentences(
				'Ein SIEM, z. B. Elastic 8.15, sammelt laut nyxta.dev ab dem 6. Dezember ca. 20 Quellen, vgl. Nr. 5 u. a. Logs.'
			)
		).toBe(1);
		expect(countSentences('Was ist ein SIEM? „Ein Werkzeug.“ Mehr nicht … Oder doch!')).toBe(4);
		expect(countSentences(' ')).toBe(0);
	});
});

describe('relatedProblem', () => {
	it('refuses unknown slugs and the post itself', () => {
		const existing = new Set(['siem', 'soc']);
		expect(relatedProblem('siem', 'soc', existing)).toBeNull();
		expect(relatedProblem('soc', 'soc', existing)).toContain('sich selbst');
		expect(relatedProblem('erfunden', 'soc', existing)).toContain('„erfunden“');
	});
});

describe('findSameTag', () => {
	it('ignores case, spaces, hyphens and underscores only', () => {
		expect(findSameTag('zero-trust', ['SOC', 'Zero Trust'])).toBe('Zero Trust');
		expect(findSameTag('C', ['C++', 'C#'])).toBeUndefined();
		expect(findSameTag('SOC', ['S-O-C', 'soc'])).toBe('soc');
	});
});
