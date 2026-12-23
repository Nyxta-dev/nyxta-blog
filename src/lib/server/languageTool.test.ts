import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { POST as postSpelling } from '../../routes/api/spelling/+server';
import { POST as postDictionary } from '../../routes/api/spelling/dictionary/+server';
import { addSpellingWord, listSpellingWords } from './db';
import {
	checkSpelling,
	createDictionary,
	getLanguageToolUrl,
	isKnownWord,
	MAX_SPELLING_CHARS,
	MAX_SPELLING_TEXTS,
	parseDictionaryWord
} from './languageTool';

describe('getLanguageToolUrl', () => {
	it('accepts an own http/https server but never the public API or non-http schemes', () => {
		expect(getLanguageToolUrl({ LANGUAGETOOL_URL: 'http://languagetool:8010/' })).toBe(
			'http://languagetool:8010'
		);
		for (const url of [
			'',
			'kaputt',
			'file:///etc/passwd',
			'ftp://languagetool:8010',
			'https://api.languagetool.org',
			'https://api.languagetoolplus.com'
		]) {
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

	it('neutralizes embedded newlines so offsets stay scoped to each text', async () => {
		const texts = ['Eins\n\nkorekt', 'Zwei'];
		const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
			const sent = (init?.body as URLSearchParams).get('text') ?? '';
			expect(sent).toBe('Eins  korekt\n\nZwei');
			return Response.json({
				matches: [
					{
						offset: sent.indexOf('korekt'),
						length: 6,
						replacements: [{ value: 'korrekt' }],
						rule: { issueType: 'misspelling' }
					}
				]
			});
		});
		const result = await checkSpelling('http://lt', texts, createDictionary([]), fetchImpl);
		expect(result).toEqual([[{ offset: 6, length: 6, suggestions: ['korrekt'] }], []]);
		expect(await checkSpelling('http://lt', [], createDictionary([]), fetchImpl)).toEqual([]);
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

describe('/api/spelling endpoints', () => {
	const editor = { author_name: 'Tom', author_handle: 'tom' };
	const callSpelling = (body: unknown, session: typeof editor | null = editor) =>
		postSpelling({
			locals: { session },
			request: new Request('http://localhost/api/spelling', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		} as unknown as Parameters<typeof postSpelling>[0]);

	const callDict = (body: unknown, session: typeof editor | null = editor) =>
		postDictionary({
			locals: { session },
			request: new Request('http://localhost/api/spelling/dictionary', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		} as unknown as Parameters<typeof postDictionary>[0]);

	it('enforces auth, config, validation and payload limits on POST /api/spelling', async () => {
		vi.stubEnv('LANGUAGETOOL_URL', '');
		try {
			await expect(callSpelling({ texts: ['Hallo'] }, null)).rejects.toMatchObject({ status: 401 });
			await expect(callSpelling({ texts: ['Hallo'] })).rejects.toMatchObject({ status: 503 });
			vi.stubEnv('LANGUAGETOOL_URL', 'http://languagetool:8010');
			await expect(callSpelling({ texts: 'kein-array' })).rejects.toMatchObject({ status: 400 });
			await expect(callSpelling({ texts: Array(MAX_SPELLING_TEXTS + 1).fill('') })).rejects.toMatchObject({
				status: 413
			});
			await expect(callSpelling({ texts: ['a'.repeat(MAX_SPELLING_CHARS + 1)] })).rejects.toMatchObject({
				status: 413
			});
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it('enforces auth and validation on POST /api/spelling/dictionary', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-dict-api-'));
		vi.stubEnv('LOCAL_DATA_PATH', path.join(dir, 'store.json'));
		vi.stubEnv('DATABASE_URL', '');
		try {
			await expect(callDict({ word: 'Zeek' }, null)).rejects.toMatchObject({ status: 401 });
			await expect(callDict({ word: '123' })).rejects.toMatchObject({ status: 400 });
			const res = await callDict({ word: 'Nyxterm' });
			expect(res.status).toBe(201);
			expect(await res.json()).toEqual({ word: 'Nyxterm' });
		} finally {
			vi.unstubAllEnvs();
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
