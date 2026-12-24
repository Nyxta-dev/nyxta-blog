export const MAX_LINK_URL_CHARS = 1000;

const PUBLIC_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
const RESERVED_ENDING =
	/(?:^|\.)(?:localhost|localdomain|local|internal|intranet|private|corp|home|lan|arpa|test|example|invalid|onion)$/;

/**
 * The normalised address if a suggestion may link to it, otherwise null:
 * https, no credentials, default port and a public host name.
 */
export function safeLinkUrl(raw: unknown): string | null {
	const value = typeof raw === 'string' ? raw.trim() : '';
	if (!/^https:\/\/[^\s\p{C}]+$/iu.test(value)) return null;
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
	if (url.hostname.length > 253) return null;
	if (!PUBLIC_HOST.test(url.hostname) || RESERVED_ENDING.test(url.hostname)) return null;
	// The editor writes addresses unescaped into Markdown, where these could end the link or a table cell.
	const href = url.href.replace(
		/[()[\]\\|`]/g,
		(char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
	);
	return href.length <= MAX_LINK_URL_CHARS ? href : null;
}
