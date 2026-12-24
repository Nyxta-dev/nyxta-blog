import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
	checkExternalLinks,
	createRequestHead,
	guardedLookup,
	isPublicAddress,
	MAX_LINKS_PER_RUN,
	refusedUrl,
	type RequestHead
} from './externalLinks';

const answers = (map: Record<string, { status: number; location?: string }>) => {
	const requested: string[] = [];
	const requestHead: RequestHead = async (url) => {
		requested.push(url.href);
		const answer = map[url.href];
		if (!answer) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
		return { status: answer.status, location: answer.location ?? null };
	};
	return { requested, requestHead };
};

describe('external links', () => {
	it.each([
		'0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255',
		'192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255', '::', '::1', '::ffff:127.0.0.1',
		'::ffff:8.8.8.8', '64:ff9b::7f00:1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'ff02::1', '2001::1',
		'2001:db8::1', '2002:7f00:1::', 'keine-adresse'
	])('treats %s as not public', (address) => expect(isPublicAddress(address)).toBe(false));

	it.each(['1.1.1.1', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111', '2a00:1450:4001:81b::200e'])(
		'treats %s as public',
		(address) => expect(isPublicAddress(address)).toBe(true)
	);

	it.each([
		'ftp://example.com/', 'http://user:pw@example.com/', 'https://example.com:8443/',
		'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/'
	])('refuses %s', (url) => expect(refusedUrl(new URL(url))).not.toBeNull());

	it('sorts answers into reachable, broken and unverifiable', async () => {
		const { requestHead } = answers({
			'https://example.com/ok': { status: 200 },
			'https://example.com/moved': { status: 301, location: '/ok' },
			'https://example.com/gone': { status: 404 },
			'https://example.com/down': { status: 503 },
			'https://example.com/forbidden': { status: 403 },
			'https://example.com/limited': { status: 429 },
			'https://example.com/loop': { status: 302, location: '/loop' }
		});
		const paths = ['ok', 'moved', 'gone', 'down', 'forbidden', 'limited', 'loop', 'no-domain'];
		const results = await checkExternalLinks(paths.map((p) => `https://example.com/${p}`), requestHead);
		const state = Object.fromEntries(results.map((r) => [r.url.split('/').at(-1), r.state]));
		expect(state).toEqual({
			ok: 'ok', moved: 'ok', gone: 'broken', down: 'broken', forbidden: 'unverifiable',
			limited: 'unverifiable', loop: 'broken', 'no-domain': 'broken'
		});
	});

	it('does not follow a redirect to an internal address', async () => {
		const { requested, requestHead } = answers({
			'https://example.com/a': { status: 302, location: 'http://169.254.169.254/latest/meta-data' },
			'https://example.com/b': { status: 302, location: 'http://example.com:9200/' }
		});
		const results = await checkExternalLinks(['https://example.com/a', 'https://example.com/b'], requestHead);
		expect(results.map((r) => r.state)).toEqual(['unverifiable', 'unverifiable']);
		expect(requested.toSorted()).toEqual(['https://example.com/a', 'https://example.com/b']);
	});

	it('blocks names that resolve to internal addresses before connecting', async () => {
		let connections = 0;
		const server = http.createServer((_, res) => res.end('secret'));
		server.on('connection', () => (connections += 1));
		await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
		try {
			const mixed = [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }];
			for (const addresses of [[mixed[1]], mixed, []]) {
				const requestHead = createRequestHead(async () => addresses);
				const url = new URL(`http://intern.example:${(server.address() as AddressInfo).port}/`);
				await expect(requestHead(url, AbortSignal.timeout(2000))).rejects.toThrow('interne Adresse');
			}
			expect(connections).toBe(0);
		} finally {
			server.close();
		}
	});

	it('hands the checked address to the connection', async () => {
		const lookup = guardedLookup(async () => [{ address: '1.1.1.1', family: 4 }]);
		const single = await new Promise((done) =>
			lookup('example.com', {}, (err, address, family) => done([err, address, family]))
		);
		expect(single).toEqual([null, '1.1.1.1', 4]);
	});

	it('requests each address once and stops at the limits', async () => {
		const requested: string[] = [];
		const many = Array.from({ length: MAX_LINKS_PER_RUN + 3 }, (_, i) => `https://example.com/${i}`);
		const results = await checkExternalLinks([...many, ...many], async (url) => {
			requested.push(url.href);
			return { status: 200, location: null };
		});
		expect(requested).toHaveLength(MAX_LINKS_PER_RUN);
		expect(results.filter((r) => r.state === 'unverifiable')).toHaveLength(3);

		const hanging: RequestHead = (_, signal) =>
			new Promise((_, fail) => signal.addEventListener('abort', () => fail(signal.reason)));
		const late = await checkExternalLinks(['https://example.com/', 'https://example.org/'], hanging, 50);
		expect(late.map((r) => r.reason)).toEqual(
			Array(2).fill('Nicht geprüft, die Zeitgrenze des Laufs war erreicht.')
		);
	});
});
