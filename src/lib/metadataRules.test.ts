import { describe, expect, it } from 'vitest';
import { findSameTag, slugHints } from './metadataRules';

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

describe('findSameTag', () => {
	it('ignores case, spaces, hyphens and underscores only', () => {
		expect(findSameTag('zero-trust', ['SOC', 'Zero Trust'])).toBe('Zero Trust');
		expect(findSameTag('C', ['C++', 'C#'])).toBeUndefined();
		expect(findSameTag('SOC', ['S-O-C', 'soc'])).toBe('soc');
	});
});
