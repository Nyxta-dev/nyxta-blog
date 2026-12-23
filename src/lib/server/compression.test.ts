import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { compressPublicResponse } from './compression';

const request = (encoding: string) => new Request('https://example.org/', {
	headers: { 'Accept-Encoding': encoding }
});

describe('anonymous response compression', () => {
	it.each(['text/html', 'text/markdown', 'image/svg+xml', 'application/rss+xml'])(
		'compresses %s without losing alternate representations or changing content', async type => {
			const source = 'Grüße aus der Redaktion. '.repeat(100);
			const original = new Response(source, {
				headers: {
					'Content-Type': type + '; charset=utf-8', Vary: 'Accept', ETag: '"before"',
					'Content-Length': String(Buffer.byteLength(source)), Link: '</>; rel="canonical"'
				}
			});
			const compressed = compressPublicResponse(request('br, gzip'), original);
			expect(compressed.headers.get('Vary')).toBe('Accept, Accept-Encoding');
			expect(compressed.headers.get('Content-Encoding')).toBe('gzip');
			expect(compressed.headers.has('Content-Length')).toBe(false);
			expect(compressed.headers.get('ETag')).toBe('W/"before"');
			expect(compressed.headers.get('Link')).toBe('</>; rel="canonical"');
			const bytes = Buffer.from(await compressed.arrayBuffer());
			expect(bytes.length).toBeLessThan(Buffer.byteLength(source));
			expect(gunzipSync(bytes).toString()).toBe(source);
		}
	);

	it.each(['', 'br', 'gzip;q=0, *;q=1', 'identity;q=1, gzip;q=0.4'])(
		'respects the requested content encoding %s', (value) => {
			const plain = new Response('Text');
			expect(compressPublicResponse(request(value), plain)).toBe(plain);
			expect(plain.headers.get('Vary')).toBe('Accept-Encoding');
		}
	);

	it.each([
		['Cache-Control', 'private, no-store'], ['Cache-Control', 'public, no-transform'],
		['Set-Cookie', 'demo=test'], ['Content-Encoding', 'br'], ['Content-Type', 'image/png'],
		['Content-Range', 'bytes 1-3/4'], ['Content-Disposition', 'attachment']
	])('skips %s %s', (name, value) => {
		const original = new Response('Text', { headers: { [name]: value } });
		expect(compressPublicResponse(request('gzip'), original)).toBe(original);
		expect(original.headers.has('Vary')).toBe(false);
	});
});
