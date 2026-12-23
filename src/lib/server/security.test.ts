import { describe, expect, it } from 'vitest';
import {
	extensionForMime,
	hasAllowedOidcGroup,
	isAllowedUploadMime,
	isSafeUploadId,
	localSvgCoverId,
	sanitizeCoverImageUrl,
	validateImageBuffer
} from './security';
import { signOidcState, toPublicSession, validateIdTokenClaims, verifyOidcState } from './auth';
import { validateUploadBackupEntry } from './db';

describe('security helpers', () => {
	it('enforces fail-closed OIDC group checks even when allowedGroups or userGroups is empty', () => {
		expect(hasAllowedOidcGroup([], ['nyxta-blog'])).toBe(false);
		expect(hasAllowedOidcGroup(['other-group'], ['nyxta-blog'])).toBe(false);
		expect(hasAllowedOidcGroup(['/nyxta-blog'], ['nyxta-blog'])).toBe(true);
		expect(hasAllowedOidcGroup([], [])).toBe(false);
		expect(hasAllowedOidcGroup(['nyxta-blog'], [])).toBe(false);
	});

	it('signs and verifies OIDC state cookies and rejects tampered or unsigned payloads', () => {
		const signed = signOidcState({ state: 'st-1', verifier: 'ver-1', nonce: 'nc-1' });
		expect(verifyOidcState(signed)).toEqual({ state: 'st-1', verifier: 'ver-1', nonce: 'nc-1' });
		expect(verifyOidcState(`${signed}x`)).toBeNull();
		expect(verifyOidcState(JSON.stringify({ state: 'st-1', verifier: 'ver-1', nonce: 'nc-1' }))).toBeNull();
		expect(verifyOidcState('not.valid.token')).toBeNull();
	});

	it('validates OIDC ID token claims strictly (iss, aud, nonce, exp)', () => {
		const nowMs = Date.UTC(2026, 11, 7, 12, 0, 0);
		const validExp = Math.floor(nowMs / 1000) + 300;
		const expected = {
			issuer: 'https://keycloak.nyxta.dev/realms/cozy',
			clientId: 'blog',
			nonce: 'nonce-123',
			nowMs
		};

		expect(
			validateIdTokenClaims(
				{ iss: 'https://keycloak.nyxta.dev/realms/cozy/', aud: 'blog', nonce: 'nonce-123', exp: validExp },
				expected
			)
		).toEqual({ ok: true });

		expect(
			validateIdTokenClaims({ aud: 'blog', nonce: 'nonce-123', exp: validExp }, expected)
		).toEqual({ ok: false, code: 'issuer_mismatch' });

		expect(
			validateIdTokenClaims({ iss: expected.issuer, nonce: 'nonce-123', exp: validExp }, expected)
		).toEqual({ ok: false, code: 'audience_mismatch' });

		expect(
			validateIdTokenClaims({ iss: expected.issuer, aud: 'blog', nonce: 'wrong', exp: validExp }, expected)
		).toEqual({ ok: false, code: 'nonce_mismatch' });

		expect(
			validateIdTokenClaims(
				{ iss: expected.issuer, aud: 'blog', nonce: 'nonce-123', exp: Math.floor(nowMs / 1000) - 120 },
				expected
			)
		).toEqual({ ok: false, code: 'token_expired' });
	});

	it('strips sensitive fields from public session summaries', () => {
		expect(
			toPublicSession({
				id: 'hmac-hash-secret',
				author_name: 'Cedric',
				author_handle: 'c3dn',
				author_email: 'cedric@nyxta.dev',
				auth_source: 'oidc',
				expires_at: '2026-12-21T00:00:00.000Z'
			})
		).toEqual({ author_name: 'Cedric', author_handle: 'c3dn' });
		expect(toPublicSession(null)).toBeNull();
	});

	it('validates image magic bytes and rejects forged payloads or SVG bypass vectors', () => {
		const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
		expect(validateImageBuffer('image/png', png).ok).toBe(true);
		expect(validateImageBuffer('image/png', Buffer.from('not a png')).ok).toBe(false);

		const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
		expect(validateImageBuffer('image/jpeg', jpg).ok).toBe(true);

		const safeSvg = Buffer.from(
			'<svg xmlns="http://www.w3.org/2000/svg"><defs><style>@font-face{src:url("data:font/woff2;base64,QUFB")}</style></defs><use href="#icon"/><circle r="4"/></svg>'
		);
		expect(validateImageBuffer('image/svg+xml', safeSvg).ok).toBe(true);

		const badSvgs = [
			'<svg onload="alert(1)"><script>alert(1)</script></svg>',
			'<svg xmlns:s="http://www.w3.org/2000/svg"><s:script>alert(1)</s:script></svg>',
			'<svg xmlns:x="http://www.w3.org/2000/svg"><x:foreignObject><body/></x:foreignObject></svg>',
			'<svg><a href="&#x6a;avascript:alert(1)">x</a></svg>',
			'<svg><a xlink:href="data:text/html;base64,PHNjcmlwdD4=">x</a></svg>',
			'<svg><image href="https://attacker.example/track.png"/></svg>',
			'<svg><animate attributeName="href" to="javascript:alert(1)"/></svg>',
			'<!DOCTYPE svg><svg><circle r="2"/></svg>',
			'<?xml-stylesheet type="text/xsl" href="https://evil.example/x.xsl"?><svg/>',
			'<svg><style>@import url("https://evil.example/a.css");</style></svg>'
		];
		for (const payload of badSvgs) {
			expect(validateImageBuffer('image/svg+xml', Buffer.from(payload)).ok).toBe(false);
		}

		expect(extensionForMime('image/jpeg')).toBe('.jpg');
	});

	it('validates upload IDs, MIME allowlists, and backup restore entries strictly', () => {
		expect(localSvgCoverId('/uploads/foo.svg')).toBe('foo.svg');
		expect(localSvgCoverId('https://example.org/uploads/foo.svg')).toBeNull();
		expect(localSvgCoverId('/uploads/../bar.svg')).toBeNull();
		expect(localSvgCoverId('/uploads/abc.png')).toBeNull();
		expect(isSafeUploadId('abc123def456.png')).toBe(true);
		expect(isSafeUploadId('../etc/passwd')).toBe(false);
		expect(isSafeUploadId('.hidden')).toBe(false);
		expect(isAllowedUploadMime('image/png')).toBe(true);
		expect(isAllowedUploadMime('text/html')).toBe(false);
		expect(isAllowedUploadMime('image/png\r\nX-Injected: 1')).toBe(false);

		const htmlBackup = validateUploadBackupEntry({
			id: 'evil.html',
			filename: 'evil.html',
			mime_type: 'text/html',
			data_base64: Buffer.from('<script>alert(1)</script>').toString('base64')
		});
		expect(htmlBackup.ok).toBe(false);

		const svgBypassBackup = validateUploadBackupEntry({
			id: 'evil.svg',
			filename: 'evil.svg',
			mime_type: 'image/svg+xml',
			data_base64: Buffer.from('<svg><s:script>alert(1)</s:script></svg>').toString('base64')
		});
		expect(svgBypassBackup.ok).toBe(false);

		const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
		const validBackup = validateUploadBackupEntry({
			id: 'abcdef123456.png',
			filename: 'diagram.png',
			mime_type: 'image/png',
			data_base64: png.toString('base64')
		});
		expect(validBackup.ok).toBe(true);
	});

	it('restricts cover image URLs to /uploads/* or https://', () => {
		expect(sanitizeCoverImageUrl('/uploads/abc123.png')).toBe('/uploads/abc123.png');
		expect(sanitizeCoverImageUrl('https://nyxta.dev/img.png')).toBe('https://nyxta.dev/img.png');
		expect(sanitizeCoverImageUrl('javascript:alert(1)')).toBeNull();
		expect(sanitizeCoverImageUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
		expect(sanitizeCoverImageUrl('/uploads/../etc/passwd')).toBeNull();
	});
});
