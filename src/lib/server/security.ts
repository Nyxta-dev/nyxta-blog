export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_BACKUP_RESTORE_ENTRIES = 500;

export const ALLOWED_IMAGE_MIME = new Set([
	'image/png',
	'image/jpeg',
	'image/webp',
	'image/gif',
	'image/svg+xml'
]);

const MIME_EXTENSIONS: Record<string, string> = {
	'image/png': '.png',
	'image/jpeg': '.jpg',
	'image/webp': '.webp',
	'image/gif': '.gif',
	'image/svg+xml': '.svg'
};

export function extensionForMime(mimeType: string): string {
	return MIME_EXTENSIONS[mimeType] || '.bin';
}

export function normalizeBaseMime(mimeType: string): string {
	return mimeType.split(';')[0]?.trim().toLowerCase() || '';
}

export function isSafeUploadId(raw: unknown): raw is string {
	if (typeof raw !== 'string') return false;
	if (!/^[a-zA-Z0-9._-]{1,128}$/.test(raw)) return false;
	if (raw === '.' || raw === '..' || raw.startsWith('.') || raw.includes('..')) return false;
	return true;
}

export function localSvgCoverId(cover: string | null | undefined): string | null {
	if (!cover?.startsWith('/uploads/')) return null;
	const id = cover.slice('/uploads/'.length);
	return isSafeUploadId(id) && /\.svg$/i.test(id) ? id : null;
}

function decodeXmlEntities(input: string): string {
	return input
		.replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => {
			const cp = Number.parseInt(hex, 16);
			return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
		})
		.replace(/&#([0-9]+);?/g, (_m, dec: string) => {
			const cp = Number.parseInt(dec, 10);
			return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
		})
		.replace(/&colon;/gi, ':')
		.replace(/&tab;/gi, '\t')
		.replace(/&newline;/gi, '\n')
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"')
		.replace(/&apos;/gi, "'")
		.replace(/&amp;/gi, '&');
}

const SVG_FORBIDDEN_TAG_RE =
	/<\s*\/?\s*(?:[a-zA-Z0-9_.-]+:)?(script|foreignObject|iframe|object|embed|applet|meta|link|base|audio|video|animate|animateTransform|animateMotion|set|handler|listener)\b/i;

const SVG_EVENT_ATTR_RE = /(?:^|[\s/])(?:[a-zA-Z0-9_.-]+:)?on[a-z]{2,}\s*=/i;

const SVG_URI_ATTR_RE =
	/(?:^|[\s/])(?:[a-zA-Z0-9_.-]+:)?(?:href|src|action|formaction|from|to|values)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;

const SAFE_SVG_DATA_URI_RE =
	/^data:(?:image\/(?:png|jpeg|jpg|webp|gif)|font\/(?:woff2?|ttf|otf)|application\/(?:font-woff2?|x-font-woff|x-font-ttf|octet-stream));base64,[a-z0-9+/=]+$/i;

function isSafeSvgUri(rawUri: string): boolean {
	const decoded = decodeXmlEntities(rawUri).replace(/[\u0000-\u0020]+/g, '').trim();
	if (!decoded) return true;
	if (decoded.startsWith('#')) return true;
	if (SAFE_SVG_DATA_URI_RE.test(decoded)) return true;
	return false;
}

function validateSvgText(rawText: string): { ok: true } | { ok: false; reason: string } {
	const text = rawText.replace(/^\uFEFF/, '').trim();
	if (!/<(?:[a-zA-Z0-9_.-]+:)?svg[\s>/]/i.test(text)) {
		return { ok: false, reason: 'Keine gültige SVG-Datei' };
	}

	// Reject DOCTYPE, ENTITY declarations, and non-xml processing instructions (e.g. xml-stylesheet)
	if (/<!(?:DOCTYPE|ENTITY)\b/i.test(text) || /<\?(?!xml(?:\s|\?>))/i.test(text)) {
		return { ok: false, reason: 'SVG enthält nicht erlaubte XML-Deklarationen' };
	}

	// Reject active / dangerous elements regardless of XML namespace prefix
	if (SVG_FORBIDDEN_TAG_RE.test(text)) {
		return { ok: false, reason: 'SVG enthält nicht erlaubte aktive Inhalte' };
	}

	// Reject inline event handlers (including namespaced variants)
	if (SVG_EVENT_ATTR_RE.test(text)) {
		return { ok: false, reason: 'SVG enthält nicht erlaubte Event-Handler' };
	}

	// Reject javascript:/vbscript: anywhere even when XML-entity-encoded
	const decodedWhole = decodeXmlEntities(text).replace(/[\u0000-\u001f]+/g, '');
	if (/(?:javascript|vbscript)\s*:/i.test(decodedWhole)) {
		return { ok: false, reason: 'SVG enthält nicht erlaubte Skript-URIs' };
	}

	// Validate all href / xlink:href / src / action attributes strictly
	SVG_URI_ATTR_RE.lastIndex = 0;
	let attrMatch: RegExpExecArray | null;
	while ((attrMatch = SVG_URI_ATTR_RE.exec(text)) !== null) {
		const rawVal = attrMatch[1] ?? attrMatch[2] ?? attrMatch[3] ?? '';
		if (!isSafeSvgUri(rawVal)) {
			return { ok: false, reason: 'SVG enthält nicht erlaubte externe oder aktive Referenzen' };
		}
	}

	// Inspect <style> blocks for @import, expression(), or external/active url()
	const styleBlockRe = /<(?:[a-zA-Z0-9_.-]+:)?style\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_.-]+:)?style>/gi;
	let styleMatch: RegExpExecArray | null;
	while ((styleMatch = styleBlockRe.exec(text)) !== null) {
		const css = decodeXmlEntities(styleMatch[1]);
		if (/@import\b|expression\s*\(|behavior\s*:/i.test(css)) {
			return { ok: false, reason: 'SVG-Style enthält nicht erlaubte CSS-Direktiven' };
		}
		const urlRe = /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]+))\s*\)/gi;
		let urlMatch: RegExpExecArray | null;
		while ((urlMatch = urlRe.exec(css)) !== null) {
			const target = (urlMatch[1] ?? urlMatch[2] ?? urlMatch[3] ?? '').trim();
			if (!isSafeSvgUri(target)) {
				return { ok: false, reason: 'SVG-Style enthält nicht erlaubte externe URLs' };
			}
		}
	}

	return { ok: true };
}

/**
 * Verifies that uploaded file bytes actually match the declared image MIME type,
 * and rejects active content (scripts, event handlers, foreignObject, entities, external/script URIs) in SVGs.
 */
export function validateImageBuffer(mimeType: string, buf: Buffer): { ok: true } | { ok: false; reason: string } {
	const baseMime = normalizeBaseMime(mimeType);
	if (!ALLOWED_IMAGE_MIME.has(baseMime)) {
		return { ok: false, reason: 'Nicht unterstützter Dateityp' };
	}
	if (buf.length < 4) {
		return { ok: false, reason: 'Datei ist leer oder beschädigt' };
	}

	if (baseMime === 'image/png') {
		const isPng =
			buf.length >= 8 &&
			buf[0] === 0x89 &&
			buf[1] === 0x50 &&
			buf[2] === 0x4e &&
			buf[3] === 0x47 &&
			buf[4] === 0x0d &&
			buf[5] === 0x0a &&
			buf[6] === 0x1a &&
			buf[7] === 0x0a;
		return isPng ? { ok: true } : { ok: false, reason: 'Ungültige PNG-Signatur' };
	}

	if (baseMime === 'image/jpeg') {
		const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
		return isJpg ? { ok: true } : { ok: false, reason: 'Ungültige JPEG-Signatur' };
	}

	if (baseMime === 'image/gif') {
		const header = buf.subarray(0, 6).toString('ascii');
		return header === 'GIF87a' || header === 'GIF89a'
			? { ok: true }
			: { ok: false, reason: 'Ungültige GIF-Signatur' };
	}

	if (baseMime === 'image/webp') {
		const isWebp =
			buf.length >= 12 &&
			buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
			buf.subarray(8, 12).toString('ascii') === 'WEBP';
		return isWebp ? { ok: true } : { ok: false, reason: 'Ungültige WebP-Signatur' };
	}

	if (baseMime === 'image/svg+xml') {
		return validateSvgText(buf.toString('utf-8'));
	}

	return { ok: false, reason: 'Nicht unterstützter Dateityp' };
}

/**
 * Only allows empty values, local `/uploads/...` paths, or `https://` URLs for cover images.
 */
export function sanitizeCoverImageUrl(raw: unknown): string | null {
	if (raw === null || raw === undefined) return null;
	if (typeof raw !== 'string') return null;
	const value = raw.trim();
	if (!value) return null;
	if (/^\/uploads\/[a-zA-Z0-9._-]+$/.test(value)) {
		return value;
	}
	try {
		const parsed = new URL(value);
		if (parsed.protocol === 'https:') {
			return parsed.toString();
		}
	} catch {}
	return null;
}

const SAFE_DOWNLOAD_PATH_RE = /^\/?(?:uploads|downloads|rules)\/[a-zA-Z0-9._/-]+$/;

/**
 * Sanitizes template/rule download paths or URLs.
 * Allows `/uploads/...`, `/downloads/...`, `downloads/...`, `rules/...`, or `https://...`.
 * Rejects path traversal (`..`), hidden segments, and javascript:/data: schemes.
 */
export function sanitizeDownloadUrl(raw: unknown): string | null {
	if (raw === null || raw === undefined) return null;
	if (typeof raw !== 'string') return null;
	const value = raw.trim();
	if (!value) return null;

	if (SAFE_DOWNLOAD_PATH_RE.test(value)) {
		const normalized = value.startsWith('/') ? value : `/${value}`;
		const segments = normalized.split('/').filter(Boolean);
		if (segments.some((seg) => seg === '.' || seg === '..' || seg.startsWith('.'))) {
			return null;
		}
		return normalized;
	}

	try {
		const parsed = new URL(value);
		if (parsed.protocol === 'https:') {
			return parsed.toString();
		}
	} catch {}
	return null;
}

const DOWNLOAD_MIME_BY_EXT: Record<string, string> = {
	'.pdf': 'application/pdf',
	'.md': 'text/markdown; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8',
	'.yaml': 'application/yaml; charset=utf-8',
	'.yml': 'application/yaml; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.csv': 'text/csv; charset=utf-8',
	'.xml': 'application/xml; charset=utf-8',
	'.toml': 'application/toml; charset=utf-8',
	'.zip': 'application/zip',
	'.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.svg': 'image/svg+xml'
};

export const ALLOWED_DOWNLOAD_EXTENSIONS = new Set(Object.keys(DOWNLOAD_MIME_BY_EXT));

export const ALLOWED_UPLOAD_BASE_MIMES = new Set<string>([
	...ALLOWED_IMAGE_MIME,
	...Object.values(DOWNLOAD_MIME_BY_EXT).map(normalizeBaseMime)
]);

export function isAllowedUploadMime(rawMime: unknown): rawMime is string {
	if (typeof rawMime !== 'string') return false;
	if (/[\r\n\u0000-\u001f]/.test(rawMime)) return false;
	const base = normalizeBaseMime(rawMime);
	return ALLOWED_UPLOAD_BASE_MIMES.has(base);
}

export function mimeTypeForDownloadFilename(filename: string): string {
	const lower = filename.trim().toLowerCase();
	const dot = lower.lastIndexOf('.');
	if (dot === -1) return 'application/octet-stream';
	const ext = lower.slice(dot);
	return DOWNLOAD_MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

/**
 * Fail-closed group authorization check for OIDC claims.
 */
export function hasAllowedOidcGroup(userGroups: string[], allowedGroups: string[]): boolean {
	if (allowedGroups.length === 0 || userGroups.length === 0) return false;
	const normalized = userGroups.map((g) => g.replace(/^\//, ''));
	return normalized.some((g) => allowedGroups.includes(g));
}
