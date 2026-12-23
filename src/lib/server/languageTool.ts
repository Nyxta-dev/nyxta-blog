import { SUGGESTED_TAGS } from '#lib/tags';
import type { SpellingFinding } from '#lib/spelling';

export const MAX_SPELLING_CHARS = 100_000;
export const MAX_SPELLING_TEXTS = 500;
export const MAX_DICTIONARY_WORDS = 2000;
const MAX_SUGGESTIONS = 5;
const TIMEOUT_MS = 15_000;
const SEPARATOR = '\n\n';

/** Technical terms LanguageTool does not know; editors add more in the CMS. */
const DEFAULT_WORDS = [
	...SUGGESTED_TAGS,
	'Nyxta',
	'Nyxcalidraw',
	'Forwarder',
	'Syslog',
	'Zeek',
	'Suricata',
	'Splunk',
	'Elasticsearch',
	'Logstash',
	'Kibana',
	'Filebeat',
	'Fail2ban',
	'Sysmon',
	'Wazuh',
	'Sigma',
	'YARA',
	'MITRE',
	'ATT&CK',
	'EDR',
	'XDR',
	'NDR',
	'IDS',
	'IPS',
	'IOC',
	'IOCs',
	'TTP',
	'TTPs',
	'CVE',
	'CVSS',
	'NIS2',
	'BSI',
	'KRITIS',
	'OIDC',
	'OAuth',
	'PKCE',
	'SAML',
	'SSO',
	'MFA',
	'TLS',
	'DNS',
	'VLAN',
	'VPN',
	'SSH',
	'PowerShell',
	'Kubernetes',
	'Docker',
	'Traefik',
	'Playbook',
	'Playbooks',
	'Runbook',
	'Runbooks',
	'Phishing',
	'Ransomware',
	'Triage',
	'Threat',
	'Hunting'
];

/** Base URL of the self-hosted LanguageTool, or null when spelling stays with the browser. */
export function getLanguageToolUrl(env: NodeJS.ProcessEnv = process.env): string | null {
	const raw = (env.LANGUAGETOOL_URL || '').trim().replace(/\/+$/, '');
	if (!raw || !URL.canParse(raw)) return null;
	const parsed = new URL(raw);
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
	// Drafts must not leave our own servers, and the public API forbids automated requests.
	if (/(^|\.)(languagetool\.org|languagetoolplus\.com)$/i.test(parsed.hostname)) return null;
	return raw;
}

export function createDictionary(words: string[]): Set<string> {
	return new Set([...DEFAULT_WORDS, ...words]);
}

/** Case matters in German: „loggen“ also allows „Loggen“, but „Docker“ does not allow „docker“. */
export function isKnownWord(dictionary: Set<string>, word: string): boolean {
	return dictionary.has(word) || dictionary.has(word.charAt(0).toLowerCase() + word.slice(1));
}

export function parseDictionaryWord(raw: unknown): string | null {
	const word = typeof raw === 'string' ? raw.trim() : '';
	return /^\S{1,80}$/.test(word) && /\p{L}/u.test(word) ? word : null;
}

interface LanguageToolMatch {
	offset: number;
	length: number;
	replacements: Array<{ value: string }>;
	rule: { issueType: string };
}

/** Checks all texts in one request and returns the misspellings per text. */
export async function checkSpelling(
	baseUrl: string,
	texts: string[],
	dictionary: Set<string>,
	fetchImpl: typeof fetch = fetch
): Promise<SpellingFinding[][]> {
	if (texts.length === 0) return [];
	// Replace line breaks with spaces (1:1 length) so no item can contain SEPARATOR.
	const sanitized = texts.map((t) => t.replace(/[\r\n]/g, ' '));
	const res = await fetchImpl(`${baseUrl}/v2/check`, {
		method: 'POST',
		redirect: 'error',
		body: new URLSearchParams({
			language: 'de-DE',
			text: sanitized.join(SEPARATOR),
			enabledCategories: 'TYPOS',
			enabledOnly: 'true'
		}),
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	if (!res.ok) throw new Error(`LanguageTool antwortet mit ${res.status}`);
	const { matches } = (await res.json()) as { matches: LanguageToolMatch[] };
	const misspellings = matches.filter((m) => m.rule.issueType === 'misspelling');

	let start = 0;
	return sanitized.map((text) => {
		const from = start;
		start += text.length + SEPARATOR.length;
		return misspellings
			.filter((m) => m.offset >= from && m.offset + m.length <= from + text.length)
			.map((m) => ({
				offset: m.offset - from,
				length: m.length,
				suggestions: m.replacements.slice(0, MAX_SUGGESTIONS).map((r) => r.value)
			}))
			.filter((f) => !isKnownWord(dictionary, text.slice(f.offset, f.offset + f.length)));
	});
}
