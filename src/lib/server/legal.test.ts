import { afterEach, describe, expect, it } from 'vitest';
import { authorProfileUrl, getContactConfig, getLegalConfig } from './legal';

const KEYS = [
	'IMPRINT_NAME',
	'IMPRINT_STREET',
	'IMPRINT_CITY',
	'IMPRINT_COUNTRY',
	'IMPRINT_EMAIL',
	'IMPRINT_PHONE',
	'CONTACT_EMAIL'
] as const;

const saved: Partial<Record<(typeof KEYS)[number], string | undefined>> = {};
for (const k of KEYS) saved[k] = process.env[k];

afterEach(() => {
	for (const k of KEYS) {
		if (saved[k] === undefined) delete process.env[k];
		else process.env[k] = saved[k];
	}
});

describe('getLegalConfig', () => {
	it('trims values and defaults country to Deutschland', () => {
		process.env.IMPRINT_NAME = '  Test Person  ';
		process.env.IMPRINT_STREET = ' Musterweg 1 ';
		process.env.IMPRINT_CITY = ' 01307 Dresden ';
		delete process.env.IMPRINT_COUNTRY;
		process.env.IMPRINT_EMAIL = ' info@example.com ';
		delete process.env.IMPRINT_PHONE;

		expect(getLegalConfig()).toEqual({
			name: 'Test Person',
			street: 'Musterweg 1',
			city: '01307 Dresden',
			country: 'Deutschland',
			email: 'info@example.com',
			phone: ''
		});
	});
});

describe('getContactConfig', () => {
	it('only links exact names from the public contact page', () => {
		for (const profile of getContactConfig().profiles) {
			expect(authorProfileUrl(' ' + profile.name + ' ')).toBe(profile.url);
			expect(authorProfileUrl(profile.name.split(' ')[0])).toBeUndefined();
		}
		expect(authorProfileUrl('Beispiel')).toBeUndefined();
	});

	it('prefers CONTACT_EMAIL and falls back to IMPRINT_EMAIL', () => {
		process.env.IMPRINT_EMAIL = ' imprint@example.com ';
		delete process.env.CONTACT_EMAIL;

		expect(getContactConfig().email).toBe('imprint@example.com');

		process.env.CONTACT_EMAIL = ' austausch@example.com ';
		expect(getContactConfig().email).toBe('austausch@example.com');
		expect(getContactConfig().profiles).toHaveLength(2);
	});
});
