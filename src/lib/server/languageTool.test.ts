import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { addSpellingWord, listSpellingWords } from './db';
import {
	checkSpelling,
	createDictionary,
	getLanguageToolUrl,
	isKnownWord,
	parseDictionaryWord
} from './languageTool';

describe('getLanguageToolUrl', () => {
	it('accepts an own server but never the public API', () => {
		expect(getLanguageToolUrl({ LANGUAGETOOL_URL: 'http://languagetool:8010/' })).toBe(
			'http://languagetool:8010'
		);
		for (const url of ['', 'kaputt', 'https://api.languagetool.org', 'https://api.languagetoolplus.com']) {
			expect(getLanguageToolUrl({ LANGUAGETOOL_URL: url })).toBeNull();
		}
	});
});

describe('checkSpelling', () => {
	it('assigns misspellings to their text and drops known words and other rules', async () => {
		const texts = ['Alles korekt.', 'CrowdSec und Nyxwort sind korekt'];
		const joined = texts.join('\n\n');
		const match = (word: string, issueType = 'misspelling', from = 0) => ({
			offset: joined.indexOf(word, from),
			length: word.length,
			replacements: Array.from({ length: 9 }, (_, i) => ({ value: `${word}${i}` })),
			rule: { issueType }
		});
		const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
			Response.json({
				matches: [
					match('korekt'),
					match('CrowdSec'),
					match('Nyxwort'),
					match('sind', 'grammar'),
					match('korekt', 'misspelling', 20)
				]
			})
		);
		const result = await checkSpelling('http://lt', texts, createDictionary(['nyxwort']), fetchImpl);
		expect(result.map((r) => r.map((f) => [f.offset, f.length]))).toEqual([[[6, 6]], [[26, 6]]]);
		expect(result[0][0].suggestions).toHaveLength(5);
		expect((fetchImpl.mock.calls[0][1]?.body as URLSearchParams).get('text')).toBe(joined);
	});
});

describe('shared dictionary', () => {
	it('still reports wrong capitalisation', () => {
		const known = (word: string) => isKnownWord(createDictionary(['loggen']), word);
		expect(['Docker', 'loggen', 'Loggen'].map(known)).toEqual([true, true, true]);
		expect(['docker', 'crowdsec', 'LOGGEN'].map(known)).toEqual([false, false, false]);
	});

	it('validates words and keeps them in the local store', async () => {
		expect(parseDictionaryWord(' Zeek ')).toBe('Zeek');
		for (const bad of ['', 'zwei Wörter', '123', 'x'.repeat(81), 5]) {
			expect(parseDictionaryWord(bad)).toBeNull();
		}
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-spelling-'));
		vi.stubEnv('LOCAL_DATA_PATH', path.join(dir, 'store.json'));
		vi.stubEnv('DATABASE_URL', '');
		try {
			await addSpellingWord('Nyxwort', 'tom');
			await addSpellingWord('Nyxwort', 'cedric');
			expect(await listSpellingWords()).toEqual(['Nyxwort']);
		} finally {
			vi.unstubAllEnvs();
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
