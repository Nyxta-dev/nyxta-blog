import type { PostCommentCategory } from './db';

export const DEFAULT_OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
export const DEFAULT_OPENROUTER_MODEL = 'google/gemini-2.5-flash';
export const DEFAULT_OPENROUTER_TIMEOUT_MS = 90_000;
export const MAX_SPELLCHECK_INPUT_CHARS = 80_000;
export const MAX_SPELLCHECK_ISSUES = 40;

export type OpenRouterReasoningEffort = 'none' | 'low' | 'medium' | 'high';

export const AI_SPELLCHECK_AUTHOR_NAME = 'KI-Lektorat';
export const AI_SPELLCHECK_AUTHOR_HANDLE = 'ai-spellcheck';

export interface SpellcheckStatus {
	configured: boolean;
	model: string;
}

export interface SpellcheckConfig {
	apiKey: string;
	model: string;
	baseUrl: string;
	timeoutMs: number;
	reasoningEffort: OpenRouterReasoningEffort;
	siteUrl: string;
}

export interface SpellcheckIssue {
	quote: string;
	suggestion: string;
	category: PostCommentCategory;
	explanation: string;
	offset: number;
}

export interface SpellcheckRunResult {
	issues: SpellcheckIssue[];
	model: string;
}

export class SpellcheckError extends Error {
	status: number;

	constructor(message: string, status = 502) {
		super(message);
		this.name = 'SpellcheckError';
		this.status = status;
	}
}

export function getSpellcheckConfig(env: NodeJS.ProcessEnv = process.env): SpellcheckConfig | null {
	const apiKey = (env.OPENROUTER_API_KEY || '').trim();
	if (!apiKey) return null;

	const model = (env.OPENROUTER_MODEL || '').trim() || DEFAULT_OPENROUTER_MODEL;
	const baseUrl = ((env.OPENROUTER_BASE_URL || '').trim() || DEFAULT_OPENROUTER_BASE_URL).replace(
		/\/+$/,
		''
	);
	const rawTimeout = Number.parseInt(env.OPENROUTER_TIMEOUT_MS || '', 10);
	const timeoutMs = Number.isFinite(rawTimeout)
		? Math.max(5_000, Math.min(180_000, rawTimeout))
		: DEFAULT_OPENROUTER_TIMEOUT_MS;
	const rawEffort = (env.OPENROUTER_REASONING_EFFORT || '').trim().toLowerCase();
	const reasoningEffort: OpenRouterReasoningEffort =
		rawEffort === 'low' || rawEffort === 'medium' || rawEffort === 'high' ? rawEffort : 'none';
	const siteUrl = (env.PUBLIC_SITE_URL || '').trim() || 'https://nyxta.dev';

	return { apiKey, model, baseUrl, timeoutMs, reasoningEffort, siteUrl };
}

export function getSpellcheckStatus(env: NodeJS.ProcessEnv = process.env): SpellcheckStatus {
	const cfg = getSpellcheckConfig(env);
	return {
		configured: Boolean(cfg),
		model: cfg?.model ?? ((env.OPENROUTER_MODEL || '').trim() || DEFAULT_OPENROUTER_MODEL)
	};
}

function stripMarkdownBlockToPlain(text: string): string {
	return text
		.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/`([^`]+)`/g, '$1')
		.replace(/<[^>]+>/g, ' ')
		.replace(/(\*\*|__|~~)(.*?)\1/g, '$2')
		.replace(/(^|[\s(])([*_])([^*_\s][^*_]*?)\2(?=[\s.,;:!?)]|$)/g, '$1$3')
		.replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1');
}

export interface PreparedSpellcheckText {
	promptText: string;
	searchablePlainText: string;
	hasCheckableText: boolean;
}

/**
 * Strips fenced code blocks, images, and Markdown structural syntax so the LLM
 * focuses strictly on German prose and returned quotes match Tiptap's plain text.
 */
export function prepareMarkdownForSpellcheck(markdown: string): PreparedSpellcheckText {
	const normalized = (markdown || '').replace(/\r\n?/g, '\n');
	const lines = normalized.split('\n');

	const promptLines: string[] = [];
	const plainLines: string[] = [];

	let activeFence: { char: string; len: number } | null = null;

	for (const line of lines) {
		const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
		if (fenceMatch) {
			const marker = fenceMatch[1];
			if (!activeFence) {
				activeFence = { char: marker[0], len: marker.length };
				promptLines.push('[CODEBLOCK]');
				continue;
			}
			if (marker[0] === activeFence.char && marker.length >= activeFence.len) {
				activeFence = null;
				continue;
			}
		}

		if (activeFence) {
			continue;
		}

		// Skip horizontal rules and markdown table delimiter lines
		if (/^\s*([-*_])\1{2,}\s*$/.test(line) || /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line)) {
			continue;
		}

		let cleanedLine = line
			.replace(/^\s*#{1,6}\s+/, '')
			.replace(/^\s*(?:>\s*)+/, '')
			.replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/, '')
			.replace(/^\s*\d+\.\s+/, '');

		// Flatten table row pipes to spaces
		if (/^\s*\|.*\|\s*$/.test(cleanedLine)) {
			cleanedLine = cleanedLine.replace(/\|/g, ' ');
		}

		const promptLine = cleanedLine
			.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
			.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
			.replace(/(\*\*|__|~~)(.*?)\1/g, '$2')
			.replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1')
			.replace(/\s+/g, ' ')
			.trim();

		const plainLine = stripMarkdownBlockToPlain(cleanedLine).replace(/\s+/g, ' ').trim();

		if (promptLine) promptLines.push(promptLine);
		if (plainLine) plainLines.push(plainLine);
	}

	const promptText = promptLines.join('\n').trim();
	const searchablePlainText = plainLines.join(' ').replace(/\s+/g, ' ').trim();
	const hasCheckableText = searchablePlainText.replace(/\[CODEBLOCK\]/g, '').trim().length >= 3;

	return {
		promptText,
		searchablePlainText,
		hasCheckableText
	};
}

function normalizeCategory(raw: unknown): PostCommentCategory {
	if (typeof raw !== 'string') return 'rechtschreibung';
	const v = raw.trim().toLowerCase();
	if (v === 'grammatik' || v === 'grammar') return 'grammatik';
	if (v === 'zeichensetzung' || v === 'punctuation' || v === 'interpunktion' || v === 'kommasetzung') {
		return 'zeichensetzung';
	}
	return 'rechtschreibung';
}

function stripOuterMarkdown(raw: string): string {
	return raw
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^[„"']+|[""']+$/g, '')
		.replace(/^(\*\*|__|~~|`)(.*)\1$/, '$2')
		.trim();
}

export function extractJsonPayload(rawContent: string): unknown {
	const trimmed = rawContent.trim();
	if (!trimmed) return null;

	try {
		return JSON.parse(trimmed);
	} catch {
		// Fall through to fenced block / substring extraction
	}

	const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
	if (fencedMatch?.[1]) {
		try {
			return JSON.parse(fencedMatch[1].trim());
		} catch {
			// Fall through
		}
	}

	const firstBrace = trimmed.indexOf('{');
	const lastBrace = trimmed.lastIndexOf('}');
	if (firstBrace !== -1 && lastBrace > firstBrace) {
		try {
			return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
		} catch {
			// Fall through
		}
	}

	const firstBracket = trimmed.indexOf('[');
	const lastBracket = trimmed.lastIndexOf(']');
	if (firstBracket !== -1 && lastBracket > firstBracket) {
		try {
			return JSON.parse(trimmed.slice(firstBracket, lastBracket + 1));
		} catch {
			// Fall through
		}
	}

	return null;
}

export function parseAndValidateSpellcheckOutput(
	rawContent: string,
	searchablePlainText: string
): SpellcheckIssue[] {
	const parsed = extractJsonPayload(rawContent);
	if (!parsed) {
		throw new SpellcheckError('KI-Antwort konnte nicht als JSON gelesen werden.', 502);
	}

	const rawIssues = Array.isArray(parsed)
		? parsed
		: typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { issues?: unknown }).issues)
			? ((parsed as { issues: unknown[] }).issues)
			: null;

	if (!rawIssues) {
		throw new SpellcheckError('KI-Antwort enthält keine gültige Fehlerliste.', 502);
	}

	const normalizedDoc = searchablePlainText.replace(/\s+/g, ' ').trim();
	const lowerDoc = normalizedDoc.toLowerCase();
	const seen = new Set<string>();
	const validated: SpellcheckIssue[] = [];

	for (const entry of rawIssues) {
		if (!entry || typeof entry !== 'object') continue;
		const rec = entry as Record<string, unknown>;
		const rawQuote = typeof rec.quote === 'string' ? rec.quote : '';
		const rawSuggestion = typeof rec.suggestion === 'string' ? rec.suggestion : '';
		const rawExplanation = typeof rec.explanation === 'string' ? rec.explanation : '';

		let quote = rawQuote.replace(/\s+/g, ' ').trim();
		let suggestion = rawSuggestion.replace(/\s+/g, ' ').trim();

		if (!quote || !suggestion || quote.length > 240 || suggestion.length > 260) continue;

		// Locate exact passage in the document (try stripped fallback if the LLM kept markdown markers)
		let offset = normalizedDoc.indexOf(quote);
		if (offset === -1) {
			const strippedQuote = stripOuterMarkdown(quote);
			const strippedSuggestion = stripOuterMarkdown(suggestion);
			if (strippedQuote) {
				offset = normalizedDoc.indexOf(strippedQuote);
				if (offset !== -1) {
					quote = strippedQuote;
					suggestion = strippedSuggestion || suggestion;
				}
			}
		}

		if (offset === -1) {
			const lowerIdx = lowerDoc.indexOf(quote.toLowerCase());
			if (lowerIdx !== -1) {
				offset = lowerIdx;
				quote = normalizedDoc.slice(lowerIdx, lowerIdx + quote.length);
			}
		}

		if (offset === -1) {
			// Discard hallucinated quotes that do not exist in the article text
			continue;
		}

		if (quote === suggestion) continue;

		const dedupeKey = `${offset}:${quote.toLowerCase()}::${suggestion.toLowerCase()}`;
		if (seen.has(dedupeKey)) continue;
		seen.add(dedupeKey);

		const category = normalizeCategory(rec.category);
		const explanation =
			rawExplanation.replace(/\s+/g, ' ').trim().slice(0, 600) ||
			`Korrekturvorschlag: „${suggestion}“ statt „${quote}“.`;

		validated.push({
			quote,
			suggestion,
			category,
			explanation,
			offset
		});

		if (validated.length >= MAX_SPELLCHECK_ISSUES) break;
	}

	validated.sort((a, b) => a.offset - b.offset);
	return validated;
}

const SYSTEM_PROMPT = `Du bist ein präzises deutsches Lektorat für technische Fachartikel (IT-Sicherheit, SOC, Detection Engineering, Netzwerk, Linux, Cloud).

Prüfe den Text ausschließlich auf objektive Fehler in diesen drei Kategorien:
1. "rechtschreibung": Tippfehler, Groß-/Kleinschreibung, Getrennt-/Zusammenschreibung nach aktueller amtlicher deutscher Rechtschreibung.
2. "grammatik": Kasus, Genus, Numerus, Kongruenz, Verbformen, falsche Artikel/Präpositionen, fehlende oder doppelte Wörter.
3. "zeichensetzung": Fehlende oder falsche Kommas und Satzzeichen.

Strikte Regeln:
- Keine Stil-, Ton- oder Formulierungsvorschläge, wenn die Stelle orthografisch und grammatisch korrekt ist.
- Ignoriere [CODEBLOCK], Inline-Code in Backticks (\`...\`), URLs, Dateipfade, CLI-Befehle, Konfigurationsnamen, Produktnamen sowie etablierte englische IT-/Security-Fachbegriffe (z. B. SIEM, SOC, WAF, Firewall, Endpoint, Reverse Proxy, Detection Engineering, Incident Response, Pull Request, Webhook, Container, Zero Trust), sofern kein eindeutiger Tippfehler oder deutscher Kopplungsfehler vorliegt.
- Erfinde keine Fehler. Wenn der Text fehlerfrei ist, antworte exakt mit {"issues": []}.

Antworte ausschließlich mit validem JSON in exakt diesem Format:
{
  "issues": [
    {
      "quote": "exakter unveränderter Textausschnitt (ca. 2 bis 7 Wörter rund um den Fehler, ohne Markdown-Zeichen)",
      "suggestion": "exakt derselbe Ausschnitt mit korrigiertem Fehler",
      "category": "rechtschreibung",
      "explanation": "Kurze, sachliche Begründung in natürlichem Deutsch (max. 1 Satz, keine englischen Grammatikbegriffe)"
    }
  ]
}

Wichtig für "quote" und "suggestion":
- "quote" muss exakt so im geprüften Text vorkommen und so gewählt sein, dass die Stelle eindeutig gefunden wird.
- "suggestion" darf nur den Fehler innerhalb von "quote" beheben, damit der Ausschnitt 1:1 ersetzt werden kann.`;

interface OpenRouterChatResponse {
	choices?: Array<{
		message?: {
			content?: string | Array<{ type?: string; text?: string }>;
			annotations?: unknown;
		};
	}>;
	error?: {
		message?: string;
		code?: number | string;
	};
}

function extractMessageContent(payload: OpenRouterChatResponse): string {
	const content = payload.choices?.[0]?.message?.content;
	if (typeof content === 'string') return content;
	if (Array.isArray(content)) {
		return content
			.map((part) => (typeof part?.text === 'string' ? part.text : ''))
			.join('\n')
			.trim();
	}
	return '';
}

/** A web search result as the API reports it, separate from the text the model wrote. */
export interface UrlCitation {
	url: string;
	title: string;
	content: string;
}

function extractCitations(payload: OpenRouterChatResponse): UrlCitation[] {
	const annotations = payload.choices?.[0]?.message?.annotations;
	if (!Array.isArray(annotations)) return [];
	return annotations.flatMap((annotation) => {
		if (annotation?.type !== 'url_citation') return [];
		// The Chat Completions format nests the fields, the Responses format does not.
		const { url, title, content } = annotation.url_citation ?? annotation;
		if (typeof url !== 'string') return [];
		return {
			url,
			title: typeof title === 'string' ? title : '',
			content: typeof content === 'string' ? content : ''
		};
	});
}

const isTimeout = (err: unknown) =>
	err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
const TIMEOUT_MESSAGE = 'Zeitüberschreitung bei der OpenRouter-Anfrage.';

/** Sends one chat request. The caller picks the parameters, because models accept different ones. */
export async function callOpenRouter(
	config: SpellcheckConfig,
	body: Record<string, unknown>,
	fetchImpl: typeof fetch
): Promise<Response> {
	try {
		return await fetchImpl(`${config.baseUrl}/chat/completions`, {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${config.apiKey}`,
				'Content-Type': 'application/json',
				'HTTP-Referer': config.siteUrl,
				'X-Title': 'nyxta.dev CMS Lektorat'
			},
			body: JSON.stringify({ model: config.model, ...body }),
			signal: AbortSignal.timeout(config.timeoutMs)
		});
	} catch (err) {
		if (isTimeout(err)) throw new SpellcheckError(TIMEOUT_MESSAGE, 504);
		throw new SpellcheckError('Verbindung zu OpenRouter fehlgeschlagen.', 502);
	}
}

/** Returns the answer text or throws a SpellcheckError. */
export async function readOpenRouterAnswer(res: Response): Promise<string> {
	return (await readOpenRouterMessage(res)).text;
}

/** The same, with the results of a web search. */
export async function readOpenRouterMessage(
	res: Response
): Promise<{ text: string; citations: UrlCitation[] }> {
	let payload: OpenRouterChatResponse | null = null;
	try {
		payload = (await res.json()) as OpenRouterChatResponse;
	} catch (err) {
		if (isTimeout(err)) throw new SpellcheckError(TIMEOUT_MESSAGE, 504);
	}

	if (!res.ok) {
		const upstreamMsg = payload?.error?.message?.trim();
		if (res.status === 401 || res.status === 403) {
			throw new SpellcheckError(
				'OpenRouter API-Key ungültig oder nicht berechtigt.',
				502
			);
		}
		if (res.status === 429) {
			throw new SpellcheckError(
				'OpenRouter Rate-Limit erreicht. Bitte kurz warten und erneut versuchen.',
				429
			);
		}
		throw new SpellcheckError(
			upstreamMsg
				? `OpenRouter-Fehler: ${upstreamMsg}`
				: `OpenRouter antwortete mit HTTP ${res.status}.`,
			502
		);
	}

	return payload
		? { text: extractMessageContent(payload), citations: extractCitations(payload) }
		: { text: '', citations: [] };
}

function spellcheckRequestBody(
	config: SpellcheckConfig,
	promptText: string,
	title: string | undefined,
	useOptionalParams: boolean
): Record<string, unknown> {
	const userMessage = title?.trim()
		? `Beitragstitel (nur Kontext, nicht in issues aufnehmen): ${title.trim()}\n\nZu prüfender Artikeltext:\n\n${promptText}`
		: `Zu prüfender Artikeltext:\n\n${promptText}`;

	const body: Record<string, unknown> = {
		temperature: 0.1,
		messages: [
			{ role: 'system', content: SYSTEM_PROMPT },
			{ role: 'user', content: userMessage }
		]
	};
	if (useOptionalParams) {
		body.response_format = { type: 'json_object' };
		body.reasoning =
			config.reasoningEffort === 'none'
				? { enabled: false }
				: { effort: config.reasoningEffort };
	}

	return body;
}

export async function runSpellcheck(
	markdown: string,
	options: {
		title?: string;
		env?: NodeJS.ProcessEnv;
		fetchImpl?: typeof fetch;
	} = {}
): Promise<SpellcheckRunResult> {
	const config = getSpellcheckConfig(options.env ?? process.env);
	if (!config) {
		throw new SpellcheckError(
			'KI-Prüfung ist nicht konfiguriert (OPENROUTER_API_KEY fehlt).',
			503
		);
	}

	if ((markdown || '').length > MAX_SPELLCHECK_INPUT_CHARS) {
		throw new SpellcheckError(
			`Beitrag ist zu lang für eine einzelne KI-Prüfung (max. ${MAX_SPELLCHECK_INPUT_CHARS} Zeichen).`,
			400
		);
	}

	const prepared = prepareMarkdownForSpellcheck(markdown);
	if (!prepared.hasCheckableText) {
		return { issues: [], model: config.model };
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const request = (useOptionalParams: boolean) =>
		callOpenRouter(
			config,
			spellcheckRequestBody(config, prepared.promptText, options.title, useOptionalParams),
			fetchImpl
		);
	let res = await request(true);
	// Some OpenRouter models reject response_format=json_object with HTTP 400; retry cleanly once without it.
	if (res.status === 400) res = await request(false);

	const content = await readOpenRouterAnswer(res);
	const issues = parseAndValidateSpellcheckOutput(content, prepared.searchablePlainText);

	return {
		issues,
		model: config.model
	};
}
