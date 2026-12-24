import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 6_000;
// Stays below the usual 60 s limit of reverse proxies.
const RUN_TIMEOUT_MS = 45_000;
const CONCURRENCY = 5;
export const MAX_LINKS_PER_RUN = 200;

export type ExternalLinkState = 'ok' | 'broken' | 'unverifiable';
export interface ExternalLinkResult {
	url: string;
	state: ExternalLinkState;
	reason: string;
}

const NON_PUBLIC_V4 = [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.88.99.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 4],
	['240.0.0.0', 4]
] as const;

const blockedV4 = new net.BlockList();
for (const [address, prefix] of NON_PUBLIC_V4) blockedV4.addSubnet(address, prefix, 'ipv4');

// Only global unicast is public. The exceptions inside it can carry or hide an IPv4 address.
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new net.BlockList();
blockedV6.addSubnet('2001::', 23, 'ipv6');
blockedV6.addSubnet('2001:db8::', 32, 'ipv6');
blockedV6.addSubnet('2002::', 16, 'ipv6');
blockedV6.addSubnet('3fff::', 20, 'ipv6');

export function isPublicAddress(address: string): boolean {
	const family = net.isIP(address);
	if (family === 4) return !blockedV4.check(address, 'ipv4');
	if (family === 6) return globalV6.check(address, 'ipv6') && !blockedV6.check(address, 'ipv6');
	return false;
}

class BlockedAddressError extends Error {}

/** Returns why an address must not be requested, or null. Host names are checked again on lookup. */
export function refusedUrl(url: URL): string | null {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'kein http oder https';
	if (url.username || url.password) return 'enthält Zugangsdaten';
	if (url.port) return 'ungewöhnlicher Port';
	const host = url.hostname.replace(/^\[|\]$/g, '');
	if (net.isIP(host) && !isPublicAddress(host)) return 'interne Adresse';
	return null;
}

export type Resolve = (host: string) => Promise<Array<{ address: string; family: number }>>;
const resolveAll: Resolve = (host) => dns.promises.lookup(host, { all: true });

export type RequestHead = (
	url: URL,
	signal: AbortSignal
) => Promise<{ status: number; location: string | null }>;

/** The connection uses exactly the addresses checked here, so a second DNS answer cannot differ. */
export function guardedLookup(resolve: Resolve): net.LookupFunction {
	return (host, options, callback) => {
		resolve(host).then(
			(addresses) => {
				if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
					callback(new BlockedAddressError('interne Adresse'), '', 0);
				} else if (options.all) {
					callback(null, addresses);
				} else {
					callback(null, addresses[0].address, addresses[0].family);
				}
			},
			(err: NodeJS.ErrnoException) => callback(err, '', 0)
		);
	};
}

export function createRequestHead(resolve: Resolve = resolveAll): RequestHead {
	return (url, signal) =>
		new Promise((done, fail) => {
			const req = (url.protocol === 'https:' ? https : http).request(
				url,
				{
					agent: false,
					lookup: guardedLookup(resolve),
					signal,
					headers: { 'User-Agent': 'nyxta-blog-linkcheck', Accept: '*/*' }
				},
				(res) => {
					done({ status: res.statusCode ?? 0, location: res.headers.location ?? null });
					// Only the status matters, the page itself is never read.
					res.destroy();
				}
			);
			req.on('error', fail);
			req.end();
		});
}

function describeError(err: unknown): Omit<ExternalLinkResult, 'url'> {
	if (err instanceof BlockedAddressError) {
		return { state: 'unverifiable', reason: 'Interne Adresse, wird nicht abgerufen.' };
	}
	const { code, name } = err as NodeJS.ErrnoException;
	if (name === 'AbortError' || name === 'TimeoutError') {
		return { state: 'broken', reason: 'Keine Antwort innerhalb der Zeitgrenze.' };
	}
	if (code === 'ENOTFOUND') return { state: 'broken', reason: 'Die Domain gibt es nicht.' };
	if (code === 'EAI_AGAIN') return { state: 'unverifiable', reason: 'Namensauflösung gestört.' };
	return { state: 'broken', reason: 'Verbindung fehlgeschlagen.' };
}

async function checkLink(
	link: string,
	requestHead: RequestHead,
	run: AbortSignal
): Promise<ExternalLinkResult> {
	let url = new URL(link);
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		const refused = refusedUrl(url);
		if (refused) {
			const reason = `${hop > 0 ? 'Weiterleitung' : 'Adresse'} wird nicht abgerufen: ${refused}.`;
			return { url: link, state: 'unverifiable', reason };
		}
		const signal = AbortSignal.any([run, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
		let answer: Awaited<ReturnType<RequestHead>>;
		try {
			answer = await requestHead(url, signal);
		} catch (err) {
			if (run.aborted) break;
			return { url: link, ...describeError(err) };
		}
		const { status, location } = answer;
		if (status >= 300 && status < 400 && location) {
			if (!URL.canParse(location, url)) {
				return { url: link, state: 'broken', reason: 'Ungültige Weiterleitung.' };
			}
			url = new URL(location, url);
			continue;
		}
		if (status >= 200 && status < 400) return { url: link, state: 'ok', reason: '' };
		const gone = status === 404 || status === 410 || status >= 500;
		return {
			url: link,
			state: gone ? 'broken' : 'unverifiable',
			reason: gone ? `Antwortet mit HTTP ${status}.` : `Nicht prüfbar (HTTP ${status}).`
		};
	}
	return run.aborted
		? { url: link, state: 'unverifiable', reason: 'Nicht geprüft, die Zeitgrenze des Laufs war erreicht.' }
		: { url: link, state: 'broken', reason: 'Zu viele Weiterleitungen.' };
}

/** Fragments never reach the server, so links that differ only there are the same address. */
export function linkKey(url: URL): string {
	const key = new URL(url);
	key.hash = '';
	return key.href;
}

/** Checks each address once. Addresses beyond the limit are reported as not checked. */
export async function checkExternalLinks(
	links: string[],
	requestHead: RequestHead = createRequestHead(),
	runTimeoutMs = RUN_TIMEOUT_MS
): Promise<ExternalLinkResult[]> {
	const unique = [
		...new Set(links.filter((link) => URL.canParse(link)).map((link) => linkKey(new URL(link))))
	];
	const queue = unique.slice(0, MAX_LINKS_PER_RUN);
	const run = AbortSignal.timeout(runTimeoutMs);
	const results: ExternalLinkResult[] = unique.slice(MAX_LINKS_PER_RUN).map((url) => ({
		url,
		state: 'unverifiable',
		reason: `Nicht geprüft, höchstens ${MAX_LINKS_PER_RUN} Adressen je Lauf.`
	}));
	const worker = async () => {
		for (let link = queue.shift(); link !== undefined; link = queue.shift()) {
			results.push(await checkLink(link, requestHead, run));
		}
	};
	await Promise.all(Array.from({ length: CONCURRENCY }, worker));
	return results;
}
