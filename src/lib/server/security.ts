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

/**
 * Verifies that uploaded file bytes actually match the declared image MIME type,
 * and rejects active content (scripts, event handlers, foreignObject, entities) in SVGs.
 */
export function validateImageBuffer(mimeType: string, buf: Buffer): { ok: true } | { ok: false; reason: string } {
	if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
		return { ok: false, reason: 'Nicht unterstützter Dateityp' };
	}
	if (buf.length < 4) {
		return { ok: false, reason: 'Datei ist leer oder beschädigt' };
	}

	if (mimeType === 'image/png') {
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

	if (mimeType === 'image/jpeg') {
		const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
		return isJpg ? { ok: true } : { ok: false, reason: 'Ungültige JPEG-Signatur' };
	}

	if (mimeType === 'image/gif') {
		const header = buf.subarray(0, 6).toString('ascii');
		return header === 'GIF87a' || header === 'GIF89a'
			? { ok: true }
			: { ok: false, reason: 'Ungültige GIF-Signatur' };
	}

	if (mimeType === 'image/webp') {
		const isWebp =
			buf.length >= 12 &&
			buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
			buf.subarray(8, 12).toString('ascii') === 'WEBP';
		return isWebp ? { ok: true } : { ok: false, reason: 'Ungültige WebP-Signatur' };
	}

	if (mimeType === 'image/svg+xml') {
		const text = buf.toString('utf-8').replace(/^\uFEFF/, '').trim();
		if (!/<svg[\s>]/i.test(text)) {
			return { ok: false, reason: 'Keine gültige SVG-Datei' };
		}
		if (
			/<script[\s>]/i.test(text) ||
			/<foreignObject[\s>]/i.test(text) ||
			/<!ENTITY\b/i.test(text) ||
			/\bon[a-z]+\s*=/i.test(text) ||
			/javascript:/i.test(text)
		) {
			return { ok: false, reason: 'SVG enthält nicht erlaubte aktive Inhalte' };
		}
		return { ok: true };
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

/**
 * Fail-closed group authorization check for OIDC claims.
 */
export function hasAllowedOidcGroup(userGroups: string[], allowedGroups: string[]): boolean {
	if (allowedGroups.length === 0) return true;
	if (userGroups.length === 0) return false;
	const normalized = userGroups.map((g) => g.replace(/^\//, ''));
	return normalized.some((g) => allowedGroups.includes(g));
}
