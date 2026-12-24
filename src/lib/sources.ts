/** Sources are stored as plain text lines. Old free-text and bare-URL lines stay valid. */
export const SOURCE_FORMAT = '[Titel – Herausgeber](https://…)';
export const MAX_SOURCES = 40;

const SEPARATOR = ' – ';
const TRACKING_PARAM =
	/^(utm_.+|gclid|gclsrc|dclid|gbraid|wbraid|fbclid|msclkid|yclid|ttclid|twclid|igshid|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok)$/i;
const VAGUE_LINK_TEXT =
	/^(hier|link|quelle|mehr|mehr dazu|mehr erfahren|weiterlesen|siehe hier|webseite|website|here|read more)$/i;

/** Missing parts are empty. */
export interface Source {
	title: string;
	publisher: string;
	url: string;
}

export function isWebUrl(raw: string): boolean {
	if (!/^https?:\/\/\S+$/i.test(raw)) return false;
	try {
		return /^https?:$/.test(new URL(raw).protocol);
	} catch {
		return false;
	}
}

export const isVagueLinkText = (text: string) => VAGUE_LINK_TEXT.test(text.trim());

/** Reads `[Titel – Herausgeber](https://…)`, `[Titel](https://…)` or a bare URL. Null for other text. */
export function parseSource(entry: string): Source | null {
	const text = entry.trim();
	if (isWebUrl(text)) return { title: '', publisher: '', url: text };
	const labelEnd = text.lastIndexOf('](');
	if (!text.startsWith('[') || !text.endsWith(')') || labelEnd === -1) return null;
	const url = text.slice(labelEnd + 2, -1);
	if (!isWebUrl(url)) return null;
	const label = ` ${text.slice(1, labelEnd).trim()} `;
	if (isWebUrl(label.trim())) return { title: '', publisher: '', url };
	const cut = label.lastIndexOf(SEPARATOR);
	if (cut === -1) return { title: label.trim(), publisher: '', url };
	return {
		title: label.slice(0, cut).trim(),
		publisher: label.slice(cut + SEPARATOR.length).trim(),
		url
	};
}

export function formatSource({ title, publisher, url }: Source): string {
	if (!title) return url;
	return `[${publisher ? `${title}${SEPARATOR}${publisher}` : title}](${url})`;
}

export function missingSourceParts({ title, publisher }: Source): ('Titel' | 'Herausgeber')[] {
	const missing: ('Titel' | 'Herausgeber')[] = [];
	if (!title || isVagueLinkText(title)) missing.push('Titel');
	if (!publisher) missing.push('Herausgeber');
	return missing;
}

/** Empty for a complete source. */
export function incompleteSourceHint(source: Source): string {
	const missing = missingSourceParts(source);
	if (missing.length === 0) return '';
	return `Unvollständig: ${missing.join(' und ')} ${missing.length > 1 ? 'fehlen' : 'fehlt'}.`;
}

function splitQuery(url: string): { base: string; params: string[]; hash: string } {
	const [, base, query = '', hash = ''] = /^([^?#]*)(?:\?([^#]*))?(#.*)?$/.exec(url) ?? ['', url];
	return { base, params: query ? query.split('&') : [], hash };
}

const paramName = (param: string) => param.split('=')[0];

export function trackingParams(url: string): string[] {
	return splitQuery(url).params.map(paramName).filter((name) => TRACKING_PARAM.test(name));
}

/** Works on the text, because `URL` would rewrite the remaining parameters. */
export function stripTracking(url: string): string {
	if (trackingParams(url).length === 0) return url;
	const { base, params, hash } = splitQuery(url);
	const kept = params.filter((param) => !TRACKING_PARAM.test(paramName(param)));
	return `${base}${kept.length > 0 ? `?${kept.join('&')}` : ''}${hash}`;
}

/** Equal for links to the same page. Expects a URL that passed `isWebUrl`. */
export function sourceUrlKey(url: string): string {
	const { host, pathname, search, hash } = new URL(stripTracking(url));
	return `${host.replace(/^www\./, '')}${pathname.replace(/\/+$/, '')}${search}${hash}`;
}

function trimUrlEnd(url: string): string {
	let unmatched = url.split(')').length - url.split('(').length;
	let end = url.length;
	for (; end > 0; end--) {
		const char = url[end - 1];
		if (char === ')' && unmatched > 0) unmatched--;
		else if (!".,;:!?'*]".includes(char)) break;
	}
	return url.slice(0, end);
}

/** All web links of a source, whatever its format. */
export function sourceUrls(entry: string): string[] {
	const source = parseSource(entry);
	if (source) return [source.url];
	return (entry.match(/https?:\/\/[^\s<>"„“”]+/gi) ?? []).map(trimUrlEnd).filter(isWebUrl);
}

/** What each source should do better, by position in the list. Only hints: nothing here blocks saving. */
export function sourceHints(sources: readonly string[]): string[][] {
	const firstPosition = new Map<string, number>();
	return sources.map((entry, index) => {
		const source = parseSource(entry);
		const urls = sourceUrls(entry);
		const hints: string[] = [];
		const incomplete = source ? incompleteSourceHint(source) : `Als ${SOURCE_FORMAT} angeben.`;
		if (incomplete) hints.push(incomplete);
		const tracking = [...new Set(urls.flatMap(trackingParams))];
		if (tracking.length > 0) hints.push(`Tracking-Parameter entfernen: ${tracking.join(', ')}.`);
		const keys = new Set(urls.map(sourceUrlKey));
		const earlier = [...keys].map((key) => firstPosition.get(key)).find((n) => n !== undefined);
		if (earlier !== undefined) hints.push(`Doppelt, steht schon in Quelle ${earlier}.`);
		for (const key of keys) if (!firstPosition.has(key)) firstPosition.set(key, index + 1);
		return hints;
	});
}

/** How readers see a source. Only http and https links get an `href`. */
export function displaySource(entry: string): { href: string | null; text: string } {
	const source = parseSource(entry);
	if (source) {
		const label = [source.title, source.publisher].filter(Boolean).join(SEPARATOR);
		return { href: source.url, text: label || source.url };
	}
	return { href: /^https?:\/\//i.test(entry) ? entry : null, text: entry };
}
