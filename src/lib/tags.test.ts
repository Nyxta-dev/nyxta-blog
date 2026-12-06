import { describe, expect, it } from 'vitest';
import { normalizeTags, tagsEqual } from './tags';

describe('tags helper', () => {
	it('normalizes arrays, strips leading hashes, and deduplicates case-insensitively', () => {
		expect(normalizeTags(['#ISMS', ' SIEM ', 'soc', 'siem', 'SOC', '  '])).toEqual([
			'ISMS',
			'SIEM',
			'soc'
		]);
	});

	it('parses comma-separated and JSON/YAML-inline strings', () => {
		expect(normalizeTags('ISMS, SIEM, SOC')).toEqual(['ISMS', 'SIEM', 'SOC']);
		expect(normalizeTags('["ISMS", "SOC"]')).toEqual(['ISMS', 'SOC']);
		expect(normalizeTags('[ISMS, SIEM, SOC]')).toEqual(['ISMS', 'SIEM', 'SOC']);
		expect(normalizeTags('')).toEqual([]);
		expect(normalizeTags(null)).toEqual([]);
	});

	it('caps count and length cleanly', () => {
		const many = Array.from({ length: 20 }, (_, i) => `Tag-${i + 1}`);
		expect(normalizeTags(many)).toHaveLength(12);
		expect(normalizeTags(['A'.repeat(60)])[0]).toHaveLength(32);
	});

	it('compares tag arrays accurately', () => {
		expect(tagsEqual(['ISMS', 'SOC'], ['ISMS', 'SOC'])).toBe(true);
		expect(tagsEqual(['ISMS', 'SOC'], ['SOC', 'ISMS'])).toBe(false);
	});
});
