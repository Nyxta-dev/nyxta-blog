import { describe, expect, it } from 'vitest';
import {
	extensionForMime,
	hasAllowedOidcGroup,
	sanitizeCoverImageUrl,
	validateImageBuffer
} from './security';

describe('security helpers', () => {
	it('enforces fail-closed OIDC group checks even when user has no groups', () => {
		expect(hasAllowedOidcGroup([], ['nyxta-blog'])).toBe(false);
		expect(hasAllowedOidcGroup(['other-group'], ['nyxta-blog'])).toBe(false);
		expect(hasAllowedOidcGroup(['/nyxta-blog'], ['nyxta-blog'])).toBe(true);
		expect(hasAllowedOidcGroup([], [])).toBe(true);
	});

	it('validates image magic bytes and rejects forged payloads or active SVGs', () => {
		const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
		expect(validateImageBuffer('image/png', png).ok).toBe(true);
		expect(validateImageBuffer('image/png', Buffer.from('not a png')).ok).toBe(false);

		const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
		expect(validateImageBuffer('image/jpeg', jpg).ok).toBe(true);

		const safeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>');
		expect(validateImageBuffer('image/svg+xml', safeSvg).ok).toBe(true);

		const xssSvg = Buffer.from('<svg onload="alert(1)"><script>alert(1)</script></svg>');
		expect(validateImageBuffer('image/svg+xml', xssSvg).ok).toBe(false);

		expect(extensionForMime('image/jpeg')).toBe('.jpg');
	});

	it('restricts cover image URLs to /uploads/* or https://', () => {
		expect(sanitizeCoverImageUrl('/uploads/abc123.png')).toBe('/uploads/abc123.png');
		expect(sanitizeCoverImageUrl('https://nyxta.dev/img.png')).toBe('https://nyxta.dev/img.png');
		expect(sanitizeCoverImageUrl('javascript:alert(1)')).toBeNull();
		expect(sanitizeCoverImageUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
		expect(sanitizeCoverImageUrl('/uploads/../etc/passwd')).toBeNull();
	});
});
