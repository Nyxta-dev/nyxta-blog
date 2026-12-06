export const MAX_TAGS_PER_POST = 12;
export const MAX_TAG_LENGTH = 32;

export const SUGGESTED_TAGS = [
	'SIEM',
	'SOC',
	'ISMS',
	'WAF',
	'Elastic',
	'Keycloak',
	'Proxmox',
	'WireGuard',
	'CrowdSec',
	'Detection',
	'Ingest',
	'Hardening',
	'Tabletop'
] as const;

export function normalizeSingleTag(raw: string): string | null {
	const cleaned = raw
		.replace(/^#+/, '')
		.replace(/[\r\n\t]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, MAX_TAG_LENGTH)
		.trim();
	return cleaned.length > 0 ? cleaned : null;
}

/**
 * Normalizes tags from an array, comma/semicolon-separated string, or JSON array string.
 * Preserves first-seen casing while deduplicating case-insensitively.
 */
export function normalizeTags(raw: unknown): string[] {
	let items: unknown[] = [];
	if (Array.isArray(raw)) {
		items = raw;
	} else if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (!trimmed) return [];
		if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
			try {
				const parsed = JSON.parse(trimmed);
				if (Array.isArray(parsed)) {
					items = parsed;
				} else {
					items = trimmed.slice(1, -1).split(/[,;]/);
				}
			} catch {
				items = trimmed.slice(1, -1).split(/[,;]/);
			}
		} else {
			items = trimmed.split(/[,;]/);
		}
	} else {
		return [];
	}

	const seen = new Set<string>();
	const result: string[] = [];
	for (const item of items) {
		if (typeof item !== 'string' && typeof item !== 'number') continue;
		const tag = normalizeSingleTag(String(item));
		if (!tag) continue;
		const key = tag.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		result.push(tag);
		if (result.length >= MAX_TAGS_PER_POST) break;
	}
	return result;
}

export function tagsEqual(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) return false;
	}
	return true;
}
