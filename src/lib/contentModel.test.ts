import { describe, expect, it } from 'vitest';
import {
	DEFAULT_TOPICS,
	computeReviewDueDate,
	contentUrlForItem,
	defaultLicenseForType,
	formatReviewDateGerman,
	formatValidationIssue,
	getLicenseInfo,
	isComplianceTopic,
	isReviewOverdue,
	isValidLicense,
	mitreAttackUrl,
	normalizeContentType,
	validateContentRecord,
	type ValidatableContent
} from './contentModel';

function validBase(overrides: Partial<ValidatableContent> = {}): ValidatableContent {
	return {
		title: 'Beispiel-Inhalt',
		type: 'beitrag',
		topic: 'SOC',
		folder: 'Betrieb',
		author: 'Cedric Selkmann',
		status: 'published',
		reviewed_at: '2026-12-06',
		review_interval: '12m',
		license: 'CC-BY-SA-4.0',
		excerpt: 'Kurzer Vorspann für den Beitrag.',
		meta: {},
		...overrides
	};
}

describe('contentModel — types, validation, review dates, and licenses (#3, #7, #10, #12)', () => {
	it('defaults legacy entries without type to beitrag and builds canonical URLs per type', () => {
		expect(normalizeContentType(undefined)).toBe('beitrag');
		expect(normalizeContentType('')).toBe('beitrag');
		expect(contentUrlForItem({ type: 'beitrag', slug: 'waf' })).toBe('/posts/waf');
		expect(contentUrlForItem({ type: 'glossar', slug: 'siem' })).toBe('/glossar/siem');
		expect(contentUrlForItem({ type: 'use-case', slug: 'kerberoasting' })).toBe('/use-cases/kerberoasting');
		expect(contentUrlForItem({ type: 'regel', slug: 'ps-encoded' })).toBe('/regeln/ps-encoded');
		expect(contentUrlForItem({ type: 'vorlage', slug: 'ir-checkliste' })).toBe('/vorlagen/ir-checkliste');
		expect(contentUrlForItem({ type: 'leitfaden', slug: 'soc-start' })).toBe('/leitfaden/soc-start');
	});

	it('allows empty required fields for drafts, but enforces common and type-specific required fields when published', () => {
		const draft = validateContentRecord(
			{
				title: 'Unfertiger Entwurf',
				type: 'use-case',
				status: 'draft',
				meta: {}
			},
			{ filePath: 'drafts/entwurf.md', validTopics: DEFAULT_TOPICS }
		);
		expect(draft.valid).toBe(true);
		expect(draft.errors).toEqual([]);

		// Invalid published beitrag (missing excerpt, folder, reviewed_at, review_interval, license)
		const badBeitrag = validateContentRecord(
			{
				title: 'Ohne Pflichtfelder',
				type: 'beitrag',
				topic: 'Unbekanntes Thema',
				status: 'published',
				excerpt: ''
			},
			{ filePath: 'posts/kaputt.md', validTopics: DEFAULT_TOPICS }
		);
		expect(badBeitrag.valid).toBe(false);
		const fields = badBeitrag.errors.map((e) => e.field);
		expect(fields).toContain('topic');
		expect(fields).toContain('folder');
		expect(fields).toContain('author');
		expect(fields).toContain('reviewed_at');
		expect(fields).toContain('review_interval');
		expect(fields).toContain('license');
		expect(fields).toContain('excerpt');
		expect(formatValidationIssue(badBeitrag.errors[0])).toContain('posts/kaputt.md');
	});

	it('validates valid and invalid examples for every content type', () => {
		// 1. glossar
		expect(
			validateContentRecord(
				validBase({ type: 'glossar', excerpt: '', meta: { short: 'Kurzdefinition', aliases: ['SIEM'], en_term: 'SIEM' } }),
				{ validTopics: DEFAULT_TOPICS }
			).valid
		).toBe(true);
		expect(
			validateContentRecord(validBase({ type: 'glossar', excerpt: '', meta: {} }), {
				validTopics: DEFAULT_TOPICS
			}).errors.map((e) => e.field)
		).toContain('short');

		// 2. use-case
		expect(
			validateContentRecord(
				validBase({
					type: 'use-case',
					excerpt: '',
					meta: {
						data_sources: ['Sysmon'],
						mitre_attack: ['T1059.001'],
						severity: 'high',
						maturity: 'produktiv'
					}
				}),
				{ validTopics: DEFAULT_TOPICS }
			).valid
		).toBe(true);
		const badUc = validateContentRecord(validBase({ type: 'use-case', excerpt: '', meta: {} }), {
			validTopics: DEFAULT_TOPICS
		});
		expect(badUc.errors.map((e) => e.field)).toEqual(
			expect.arrayContaining(['data_sources', 'mitre_attack', 'severity', 'maturity'])
		);

		// 3. regel
		expect(
			validateContentRecord(
				validBase({
					type: 'regel',
					license: 'Apache-2.0',
					excerpt: '',
					meta: {
						format: 'Sigma',
						rule_file: '/rules/sigma/test.yml',
						tested_with: ['Elastic 8.15']
					}
				}),
				{ validTopics: DEFAULT_TOPICS }
			).valid
		).toBe(true);
		const badRegel = validateContentRecord(validBase({ type: 'regel', excerpt: '', meta: {} }), {
			validTopics: DEFAULT_TOPICS
		});
		expect(badRegel.errors.map((e) => e.field)).toEqual(
			expect.arrayContaining(['format', 'rule_file', 'tested_with'])
		);

		// 4. vorlage
		expect(
			validateContentRecord(
				validBase({
					type: 'vorlage',
					excerpt: '',
					meta: { download: '/downloads/checkliste.pdf', audience: 'SOC-Analysten' }
				}),
				{ validTopics: DEFAULT_TOPICS }
			).valid
		).toBe(true);
		const badVorlage = validateContentRecord(validBase({ type: 'vorlage', excerpt: '', meta: {} }), {
			validTopics: DEFAULT_TOPICS
		});
		expect(badVorlage.errors.map((e) => e.field)).toEqual(
			expect.arrayContaining(['download', 'audience'])
		);

		// 5. leitfaden
		expect(
			validateContentRecord(
				validBase({
					type: 'leitfaden',
					excerpt: '',
					meta: { steps: ['schritt-1', 'schritt-2'], estimated_time: '30 Min.' }
				}),
				{ validTopics: DEFAULT_TOPICS }
			).valid
		).toBe(true);
		const badGuide = validateContentRecord(validBase({ type: 'leitfaden', excerpt: '', meta: {} }), {
			validTopics: DEFAULT_TOPICS
		});
		expect(badGuide.errors.map((e) => e.field)).toContain('steps');
	});

	it('calculates review due dates, overdue flags, German date formatting, and Compliance topic condition (#7)', () => {
		const due = computeReviewDueDate('2025-06-01', '6m');
		expect(due?.toISOString().slice(0, 10)).toBe('2025-12-01');

		expect(isReviewOverdue('2025-06-01', '6m', new Date('2025-12-02T00:00:00Z'))).toBe(true);
		expect(isReviewOverdue('2025-06-01', '6m', new Date('2025-12-01T00:00:00Z'))).toBe(false);
		expect(isReviewOverdue('2026-06-01', '12m', new Date('2026-12-07T00:00:00Z'))).toBe(false);

		expect(formatReviewDateGerman('2026-12-06')).toBe('06.12.2026');

		expect(isComplianceTopic('Compliance und Governance')).toBe(true);
		expect(isComplianceTopic('  compliance und governance ')).toBe(true);
		expect(isComplianceTopic('SOC')).toBe(false);
	});

	it('resolves default and custom licenses and builds MITRE ATT&CK URLs (#9, #10)', () => {
		expect(defaultLicenseForType('beitrag')).toBe('CC-BY-SA-4.0');
		expect(defaultLicenseForType('regel')).toBe('Apache-2.0');
		expect(getLicenseInfo('CC-BY-SA-4.0').url).toContain('creativecommons.org/licenses/by-sa/4.0');
		expect(getLicenseInfo('Apache-2.0').url).toContain('apache.org/licenses/LICENSE-2.0');
		expect(isValidLicense('MIT')).toBe(true);
		expect(isValidLicense('invalid license with spaces')).toBe(false);

		expect(mitreAttackUrl('T1059')).toBe('https://attack.mitre.org/techniques/T1059/');
		expect(mitreAttackUrl('T1059.001')).toBe('https://attack.mitre.org/techniques/T1059/001/');
	});
});
