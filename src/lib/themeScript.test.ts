import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync('src/app.html', 'utf8');
const script = /<script nonce[^>]*>([\s\S]*?)<\/script>/.exec(html)![1];

function themeFor(saved: string | null | Error, systemDark: boolean) {
	let theme = '';
	const localStorage = {
		getItem() {
			if (saved instanceof Error) throw saved;
			return saved;
		}
	};
	const document = { documentElement: { setAttribute: (_: string, t: string) => (theme = t) } };
	new Function('localStorage', 'document', 'matchMedia', script)(localStorage, document, () => ({
		matches: systemDark
	}));
	return theme;
}

describe('theme script in app.html', () => {
	it('follows the system without a valid saved choice', () => {
		for (const saved of [null, 'purple', new Error('storage blocked')]) {
			expect(themeFor(saved, true)).toBe('dark');
			expect(themeFor(saved, false)).toBe('light');
		}
	});

	it('prefers the saved choice', () => {
		expect(themeFor('light', true)).toBe('light');
		expect(themeFor('dark', false)).toBe('dark');
	});
});
