import { describe, expect, it } from 'vitest';
import { authorInitials, formatIssueNumber, isValidSlug, slugify } from './slug';

describe('slug utilities', () => {
	it('transliterates German umlauts and sharp s cleanly', () => {
		expect(slugify('Übermäßige Öl-Prüfung auf nyxta.dev')).toBe(
			'uebermaessige-oel-pruefung-auf-nyxta-dev'
		);
	});

	it('validates clean URL slugs', () => {
		expect(isValidSlug('crowdsec-waf-hetzner-proxy-wireguard')).toBe(true);
		expect(isValidSlug('Invalid_Slug')).toBe(false);
		expect(isValidSlug('-leading')).toBe(false);
	});

	it('formats issue numbers with zero padding', () => {
		expect(formatIssueNumber(1)).toBe('#01');
		expect(formatIssueNumber(14)).toBe('#14');
		expect(formatIssueNumber(null)).toBe('Entwurf');
	});

	it('derives two-letter initials', () => {
		expect(authorInitials('Cedric Selkmann')).toBe('CS');
		expect(authorInitials('Hack2C')).toBe('HA');
	});
});
