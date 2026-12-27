import { describe, expect, it } from 'vitest';
import { SECTION_CONFIGS, getLicenseInfo } from '#lib/contentModel';
import {
	allLabel,
	countLabel,
	distinctTags,
	entryChips,
	entryFacts,
	gutterLabel,
	neighbourLabel,
	type EntryItem
} from './entries';

const item = (overrides: Partial<EntryItem>): EntryItem => ({
	type: 'beitrag',
	issue_number: null,
	topic: 'SOC',
	tags: [],
	author_name: 'Tom Wieczorek',
	published_at: '2026-12-23T11:19:41.000Z',
	readingMinutes: 16,
	meta: {},
	...overrides
});
const texts = (facts: Array<{ text: string }>) => facts.map((f) => f.text);

describe('gutterLabel', () => {
	it('numbers posts and names every other published type instead of calling it a draft', () => {
		expect(gutterLabel(item({ issue_number: 2 }))).toEqual({ value: '#02' });
		expect(gutterLabel(item({ type: 'glossar' }))).toEqual({ value: 'Glossar' });
		expect(gutterLabel(item({ type: 'regel' }))).toEqual({ value: 'Regel' });
		expect(gutterLabel(item({ type: 'use-case' }))).toEqual({ value: 'Use Case' });
	});

	it('shows the most useful property inside its own section', () => {
		const useCase = item({ type: 'use-case', meta: { severity: 'Hoch' } });
		expect(gutterLabel(useCase, true)).toEqual({ value: 'Hoch', note: 'Schweregrad' });
		expect(gutterLabel(useCase)).toEqual({ value: 'Use Case' });
		expect(gutterLabel(item({ type: 'regel', meta: { format: 'Sigma' } }), true)).toEqual({
			value: 'Sigma',
			note: 'Format'
		});
		expect(gutterLabel(item({ type: 'leitfaden', meta: { steps: ['a'] } }), true)).toEqual({
			value: '1',
			note: 'Schritt'
		});
		expect(gutterLabel(item({ type: 'use-case' }), true)).toEqual({ value: 'Use Case' });
	});
});

describe('neighbourLabel', () => {
	it('uses the right German ending for each type', () => {
		expect(neighbourLabel(item({ issue_number: 3 }), true)).toEqual({
			value: '#03',
			note: 'Neuerer Beitrag'
		});
		expect(neighbourLabel(item({ type: 'regel' }), false)).toEqual({ value: 'Regel', note: 'Ältere' });
		expect(neighbourLabel(item({ type: 'glossar' }), true)).toEqual({
			value: 'Begriff',
			note: 'Neuerer'
		});
	});
});

describe('countLabel', () => {
	const posts = (count: number, total: number, filtered: boolean) =>
		countLabel(count, total, filtered, 'Beitrag', 'Beiträge').text;

	it('counts with the right German noun', () => {
		expect(posts(2, 2, false)).toBe('2 Beiträge');
		expect(posts(1, 1, false)).toBe('1 Beitrag');
		expect(posts(1, 2, true)).toBe('1 von 2 Beiträgen');
		expect(posts(0, 1, true)).toBe('0 von 1 Beitrag');
		expect(countLabel(1, 3, true, 'Regel', 'Regeln')).toEqual({
			value: '1 von 3',
			noun: 'Regeln',
			text: '1 von 3 Regeln'
		});
		expect(countLabel(1, 2, true, 'Use Case', 'Use Cases').text).toBe('1 von 2 Use Cases');
	});
});

describe('allLabel', () => {
	it('names the whole section', () => {
		expect(allLabel(SECTION_CONFIGS.beitrag)).toBe('Alle Beiträge');
		expect(allLabel(SECTION_CONFIGS.glossar)).toBe('Alle Begriffe');
	});
});

describe('distinctTags', () => {
	it('drops a tag that only repeats the topic', () => {
		expect(distinctTags('SOC', ['soc', 'Glossar'])).toEqual(['Glossar']);
		expect(distinctTags('Notizen', undefined)).toEqual([]);
	});
});

describe('entryFacts', () => {
	it('keeps one order for every list and links the topic to the list it is shown in', () => {
		const facts = entryFacts(item({ topic: 'SIEM & Co' }), '/posts');
		expect(facts[0]).toEqual({ text: 'SIEM & Co', href: '/posts?topic=SIEM%20%26%20Co' });
		expect(texts(facts).slice(1)).toEqual(['Tom Wieczorek', '23. Dez. 2026', '16 Min.']);
		expect(facts[2].datetime).toBe('2026-12-23T11:19:41.000Z');
	});

	it('returns to the list on the front page instead of the top of the page', () => {
		const post = item({ tags: ['VPN'] });
		expect(entryFacts(post, '/', { anchor: '#themen' })[0].href).toBe('/?topic=SOC#themen');
		expect(entryChips(post, '/', '#themen')[0].href).toBe('/?tag=VPN#themen');
	});

	it('shows audience and license on templates (#10)', () => {
		const facts = entryFacts(
			item({
				type: 'vorlage',
				meta: { audience: 'SOC-Analysten' },
				licenseInfo: getLicenseInfo('CC-BY-SA-4.0', 'vorlage')
			}),
			'/vorlagen',
			{ detailed: true, inOwnSection: true }
		);
		expect(texts(facts)).toContain('Zielgruppe: SOC-Analysten');
		const license = facts.find((f) => f.text === 'Lizenz: CC-BY-SA-4.0');
		expect(license?.href).toContain('creativecommons.org');
		expect(license?.external).toBe(true);
	});

	it('does not repeat what the gutter shows', () => {
		const useCase = item({ type: 'use-case', meta: { severity: 'Hoch', maturity: 'Produktiv' } });
		expect(texts(entryFacts(useCase, '/use-cases', { detailed: true, inOwnSection: true }))).toEqual([
			'SOC',
			'Reifegrad: Produktiv',
			'Tom Wieczorek',
			'23. Dez. 2026',
			'16 Min.'
		]);
		expect(texts(entryFacts(useCase, '/suche', { detailed: true }))).toContain('Schweregrad: Hoch');
	});
});

describe('entryChips', () => {
	it('puts techniques before tags and links tags to the current list', () => {
		const chips = entryChips(
			item({ tags: ['SOC', 'VPN'], meta: { mitre_attack: ['T1110'] } }),
			'/use-cases'
		);
		expect(chips).toEqual([
			{ text: 'T1110', href: '/suche?mitre=T1110', accent: true },
			{ text: 'VPN', href: '/use-cases?tag=VPN' }
		]);
	});
});
