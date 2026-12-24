import { describe, expect, it } from 'vitest';
import { MAX_LINK_URL_CHARS, safeLinkUrl } from './linkUrl';

describe('safeLinkUrl', () => {
	it('accepts public https addresses and normalises them', () => {
		expect(safeLinkUrl(' HTTPS://NVD.nist.gov:443/vuln/detail/CVE-2021-44228 ')).toBe(
			'https://nvd.nist.gov/vuln/detail/CVE-2021-44228'
		);
		expect(safeLinkUrl('https://www.bsi.bund.de')).toBe('https://www.bsi.bund.de/');
		expect(safeLinkUrl('https://bücher.example.com/ä?q=1#x')).toBe(
			'https://xn--bcher-kva.example.com/%C3%A4?q=1#x'
		);
	});

	it('refuses other schemes, credentials and ports', () => {
		for (const url of [
			'http://example.com/',
			'javascript:alert(1)',
			'data:text/html,x',
			'//example.com/',
			'example.com',
			'https:example.com',
			'https://user@example.com/',
			'https://user:geheim@example.com/',
			'https://example.com@evil.com/',
			'https://example.com:8443/',
			'https://exa\nmple.com/',
			'https://example.com/a b',
			'https://example.com/\u202Egpj.exe',
			`https://example.com/${'x'.repeat(MAX_LINK_URL_CHARS)}`,
			'https://',
			'',
			null,
			42
		]) {
			expect(safeLinkUrl(url), String(url)).toBeNull();
		}
	});

	it('refuses hosts that are not public names', () => {
		for (const host of [
			'localhost',
			'app.localhost',
			'intranet',
			'127.0.0.1',
			'2130706433',
			'0x7f.1',
			'192.168.0.10',
			'[::1]',
			'nas.local',
			'metadata.google.internal',
			'router.lan',
			'nas.home.arpa',
			'example.com.',
			'a..com',
			'-a.com',
			'a_b.com'
		]) {
			expect(safeLinkUrl(`https://${host}/`), host).toBeNull();
		}
	});

	it('leaves no character that could end a Markdown link', () => {
		const url = safeLinkUrl('https://example.com/a_(b)?c=[d]|`e`\\)&f=1');
		expect(url).toBe('https://example.com/a_%28b%29?c=%5Bd%5D%7C%60e%60%5C%29&f=1');
		expect(safeLinkUrl(url)).toBe(url);
	});
});
