import { describe, expect, it } from 'vitest';
import {
	displaySource,
	formatSource,
	isWebUrl,
	parseSource,
	sourceHints,
	sourceUrls,
	stripTracking
} from './sources';

const complete = '[IT-Grundschutz – BSI](https://www.bsi.bund.de/grundschutz)';

describe('parseSource and formatSource', () => {
	it('round-trips the common format', () => {
		const cases = {
			[complete]: ['IT-Grundschutz', 'BSI'],
			'[SIEM – Teil 2 – Elastic](https://elastic.co/siem?a=1&b=x%20y#teil)': ['SIEM – Teil 2', 'Elastic'],
			'[Phishing (Betrug) – Wikipedia](https://de.wikipedia.org/wiki/Phishing_(Betrug))': [
				'Phishing (Betrug)',
				'Wikipedia'
			],
			'[[MS-KILE]: Kerberos, "v5"; Übersicht – Microsoft](https://learn.microsoft.com/kile)': [
				'[MS-KILE]: Kerberos, "v5"; Übersicht',
				'Microsoft'
			],
			'[Nur ein Titel](https://example.org/)': ['Nur ein Titel', ''],
			'https://doc.crowdsec.net/': ['', '']
		};
		for (const [entry, [title, publisher]] of Object.entries(cases)) {
			const source = parseSource(entry);
			expect(source, entry).toMatchObject({ title, publisher });
			expect(formatSource(source!)).toBe(entry);
		}
	});

	it('reads only http and https links', () => {
		for (const entry of [
			'BSI, IT-Grundschutz, 2023',
			'[Titel – Herausgeber](javascript:alert(1))',
			'[Titel – Herausgeber](data:text/html,x)',
			'[Titel – Herausgeber](//example.org)',
			'[Titel – Herausgeber](https://)',
			'[Titel – Herausgeber]'
		]) {
			expect(parseSource(entry), entry).toBeNull();
		}
		expect(isWebUrl('HTTPS://EXAMPLE.ORG/A')).toBe(true);
	});
});

describe('displaySource', () => {
	it('shows title and publisher as link', () => {
		expect(displaySource(complete)).toEqual({
			href: 'https://www.bsi.bund.de/grundschutz',
			text: 'IT-Grundschutz – BSI'
		});
		expect(displaySource('[Nur Titel](https://example.org)').text).toBe('Nur Titel');
	});

	it('keeps old entries as they were', () => {
		const url = 'https://doc.crowdsec.net/';
		expect(displaySource(url)).toEqual({ href: url, text: url });
		for (const text of ['BSI, Grundschutz, 2023', `CrowdSec: ${url}`, '[x – y](javascript:alert(1))']) {
			expect(displaySource(text)).toEqual({ href: null, text });
		}
	});
});

describe('stripTracking', () => {
	it('removes tracking parameters and leaves the rest as written', () => {
		expect(stripTracking('https://a.de/x?utm_source=n&id=1%20a&fbclid=z&flag#teil')).toBe(
			'https://a.de/x?id=1%20a&flag#teil'
		);
		expect(stripTracking('https://a.de/x?gclid=1')).toBe('https://a.de/x');
		expect(stripTracking('https://a.de/x?reference=1')).toBe('https://a.de/x?reference=1');
	});
});

describe('sourceHints', () => {
	it('names what each entry lacks', () => {
		expect(
			sourceHints([
				complete,
				'https://a.de/x',
				'[Titel](https://b.de/x?utm_medium=mail)',
				'[hier – BSI](https://c.de)',
				'Buch, Verlag, 2020'
			])
		).toEqual([
			[],
			['Unvollständig: Titel und Herausgeber fehlen.'],
			['Unvollständig: Herausgeber fehlt.', 'Tracking-Parameter entfernen: utm_medium.'],
			['Unvollständig: Titel fehlt.'],
			['Als [Titel – Herausgeber](https://…) angeben.']
		]);
	});

	it('finds the same page behind different spellings', () => {
		const hints = sourceHints([
			'[A – B](https://www.a.de/x/)',
			'[A2 – B](http://a.de/x?utm_source=n)',
			'Siehe auch https://a.de/x.',
			'[C – B](https://a.de/x?id=1)'
		]);
		expect(hints.map((h) => h.some((hint) => hint.includes('Quelle 1')))).toEqual([
			false,
			true,
			true,
			false
		]);
	});
});

describe('sourceUrls', () => {
	it('finds links in old free text without the punctuation around them', () => {
		expect(sourceUrls('CrowdSec (https://doc.crowdsec.net/a_(b)), siehe https://a.de/x.')).toEqual([
			'https://doc.crowdsec.net/a_(b)',
			'https://a.de/x'
		]);
	});
});
