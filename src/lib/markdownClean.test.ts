import { describe, expect, it } from 'vitest';
import { cleanEditorMarkdown } from './markdownClean';

describe('cleanEditorMarkdown', () => {
	it('removes standalone &nbsp; blank-line markers and collapses excess newlines', () => {
		const raw = '## Titel\n\n&nbsp;\n\n- [ ] WireGuard aktiv\n\n\n\nAbsatz\n';
		expect(cleanEditorMarkdown(raw)).toBe('## Titel\n\n- [ ] WireGuard aktiv\n\nAbsatz');
	});

	it('preserves GFM tables and fenced code blocks intact', () => {
		const raw = '| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```bash\necho ok\n```';
		expect(cleanEditorMarkdown(raw)).toBe(raw);
	});
});
