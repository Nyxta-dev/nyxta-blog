import { describe, expect, it, vi } from 'vitest';
import {
	DEFAULT_OPENROUTER_BASE_URL,
	DEFAULT_OPENROUTER_MODEL,
	SpellcheckError,
	getSpellcheckConfig,
	getSpellcheckStatus,
	parseAndValidateSpellcheckOutput,
	prepareMarkdownForSpellcheck,
	runSpellcheck
} from './spellcheck';

describe('spellcheck config & status', () => {
	it('reports unconfigured when OPENROUTER_API_KEY is missing', () => {
		expect(getSpellcheckConfig({})).toBeNull();
		expect(getSpellcheckStatus({})).toEqual({
			configured: false,
			model: DEFAULT_OPENROUTER_MODEL
		});
	});

	it('reads OpenRouter defaults and custom overrides', () => {
		const cfg = getSpellcheckConfig({
			OPENROUTER_API_KEY: 'sk-or-test',
			OPENROUTER_MODEL: 'anthropic/claude-sonnet-4.5',
			OPENROUTER_BASE_URL: 'https://proxy.example.com/v1/',
			OPENROUTER_TIMEOUT_MS: '999999',
			OPENROUTER_REASONING_EFFORT: 'low',
			PUBLIC_SITE_URL: 'https://nyxta.dev'
		});
		expect(cfg).toEqual({
			apiKey: 'sk-or-test',
			model: 'anthropic/claude-sonnet-4.5',
			baseUrl: 'https://proxy.example.com/v1',
			timeoutMs: 180_000,
			reasoningEffort: 'low',
			siteUrl: 'https://nyxta.dev'
		});
	});
});

describe('prepareMarkdownForSpellcheck', () => {
	it('strips fenced code blocks, images, and markdown syntax while preserving prose', () => {
		const md = [
			'## Einfuehrung in **SIEM**',
			'',
			'Mit `systemctl reload` starten wir den [Dienst](https://nyxta.dev) neu.',
			'',
			'```yaml',
			'teh_broken_identifier: true',
			'```',
			'',
			'![Architektur](/uploads/arch.svg)',
			'',
			'- Erster Punkt mit Tippfehlr'
		].join('\n');

		const prepared = prepareMarkdownForSpellcheck(md);
		expect(prepared.hasCheckableText).toBe(true);
		expect(prepared.promptText).toContain('[CODEBLOCK]');
		expect(prepared.promptText).toContain('`systemctl reload`');
		expect(prepared.promptText).not.toContain('teh_broken_identifier');
		expect(prepared.searchablePlainText).toContain('Einfuehrung in SIEM');
		expect(prepared.searchablePlainText).toContain('Mit systemctl reload starten wir den Dienst neu.');
		expect(prepared.searchablePlainText).toContain('Erster Punkt mit Tippfehlr');
		expect(prepared.searchablePlainText).not.toContain('teh_broken_identifier');
		expect(prepared.searchablePlainText).not.toContain('/uploads/arch.svg');
	});

	it('marks code-only markdown as not checkable', () => {
		const prepared = prepareMarkdownForSpellcheck('```bash\necho "hi"\n```');
		expect(prepared.hasCheckableText).toBe(false);
	});
});

describe('parseAndValidateSpellcheckOutput', () => {
	const plain =
		'Die Konfiguartion der Firewall ist wichtig damit Angriffe früh erkannt werden. Weitere Details stehen im Handbuch.';

	it('parses fenced JSON, filters hallucinations & no-ops, and orders by document offset', () => {
		const raw = [
			'```json',
			JSON.stringify({
				issues: [
					{
						quote: 'wichtig damit Angriffe',
						suggestion: 'wichtig, damit Angriffe',
						category: 'zeichensetzung',
						explanation: 'Vor der Konjunktion „damit“ steht ein Komma.'
					},
					{
						quote: 'dieser satz existiert gar nicht',
						suggestion: 'Dieser Satz existiert gar nicht',
						category: 'rechtschreibung',
						explanation: 'Halluziniert.'
					},
					{
						quote: 'im Handbuch.',
						suggestion: 'im Handbuch.',
						category: 'grammatik',
						explanation: 'No-op.'
					},
					{
						quote: '**Die Konfiguartion der**',
						suggestion: '**Die Konfiguration der**',
						category: 'spelling',
						explanation: 'Tippfehler: „Konfiguration“ statt „Konfiguartion“.'
					}
				]
			}),
			'```'
		].join('\n');

		const issues = parseAndValidateSpellcheckOutput(raw, plain);
		expect(issues).toHaveLength(2);
		expect(issues[0]).toMatchObject({
			quote: 'Die Konfiguartion der',
			suggestion: 'Die Konfiguration der',
			category: 'rechtschreibung'
		});
		expect(issues[1]).toMatchObject({
			quote: 'wichtig damit Angriffe',
			suggestion: 'wichtig, damit Angriffe',
			category: 'zeichensetzung'
		});
		expect(issues[0].offset).toBeLessThan(issues[1].offset);
	});
});

describe('runSpellcheck (OpenRouter HTTP integration)', () => {
	it('sends OpenRouter headers and retries without response_format on HTTP 400', async () => {
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ error: { message: 'response_format not supported' } }), {
					status: 400,
					headers: { 'Content-Type': 'application/json' }
				})
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						choices: [
							{
								message: {
									content: JSON.stringify({
										issues: [
											{
												quote: 'Der Servr startet',
												suggestion: 'Der Server startet',
												category: 'rechtschreibung',
												explanation: 'Tippfehler: „Server“.'
											}
										]
									})
								}
							}
						]
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				)
			);

		const result = await runSpellcheck('Der Servr startet automatisch.', {
			title: 'Systemd',
			env: {
				OPENROUTER_API_KEY: 'sk-or-test-key',
				PUBLIC_SITE_URL: 'https://nyxta.dev'
			},
			fetchImpl: fetchMock
		});

		expect(fetchMock).toHaveBeenCalledTimes(2);
		const [url1, init1] = fetchMock.mock.calls[0];
		expect(url1).toBe(`${DEFAULT_OPENROUTER_BASE_URL}/chat/completions`);
		expect((init1?.headers as Record<string, string>).Authorization).toBe('Bearer sk-or-test-key');
		expect((init1?.headers as Record<string, string>)['HTTP-Referer']).toBe('https://nyxta.dev');
		expect(JSON.parse(String(init1?.body)).response_format).toEqual({ type: 'json_object' });
		expect(JSON.parse(String(init1?.body)).reasoning).toEqual({ enabled: false });

		const [, init2] = fetchMock.mock.calls[1];
		expect(JSON.parse(String(init2?.body)).response_format).toBeUndefined();
		expect(JSON.parse(String(init2?.body)).reasoning).toBeUndefined();

		expect(result.model).toBe(DEFAULT_OPENROUTER_MODEL);
		expect(result.issues).toHaveLength(1);
		expect(result.issues[0].suggestion).toBe('Der Server startet');
	});

	it('throws 503 SpellcheckError when unconfigured', async () => {
		await expect(runSpellcheck('Ein Text.', { env: {} })).rejects.toMatchObject({
			name: 'SpellcheckError',
			status: 503
		} satisfies Partial<SpellcheckError>);
	});

	it('returns empty issues without calling OpenRouter for code-only posts', async () => {
		const fetchMock = vi.fn<typeof fetch>();
		const result = await runSpellcheck('```bash\nwhoami\n```', {
			env: { OPENROUTER_API_KEY: 'sk-or-test' },
			fetchImpl: fetchMock
		});
		expect(result.issues).toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
