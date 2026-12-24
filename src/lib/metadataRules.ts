import type { ContentType } from './contentModel';

/** Shared by the CMS hints, the AI suggestions and the MCP connector. */
export const MAX_SLUG_CHARS = 60;
export const MAX_SLUG_WORDS = 6;
export const MAX_TITLE_CHARS = 80;
export const MIN_EXCERPT_CHARS = 120;
export const MAX_EXCERPT_CHARS = 220;
export const MAX_EXCERPT_SENTENCES = 2;
export const MAX_RELATED = 50;

const FILLER_WORDS = new Set(
	(
		'aber als am an auch auf aus bei beim das dem den der des die ein eine einem einen einer eines ' +
		'fuer hinter im in ist mit nach oder ohne sich sind so ueber um und unter vom von vor was ' +
		'wenn wer wie wir wird zu zum zur'
	).split(' ')
);

export const isPlaceholderSlug = (slug: string) => /^neuer-entwurf(-\d+)?$/.test(slug);

/** What a valid slug should do better. Only hints: nothing here blocks saving or publishing. */
export function slugHints(slug: string, type: ContentType): string[] {
	if (isPlaceholderSlug(slug)) return ['Der Slug ist noch der Platzhalter eines neuen Entwurfs.'];
	const words = slug.split('-');
	const fillers = words.filter((word) => FILLER_WORDS.has(word));
	const hints: string[] = [];
	if (slug.length > MAX_SLUG_CHARS) hints.push(`Höchstens ${MAX_SLUG_CHARS} Zeichen verwenden.`);
	if (words.length > MAX_SLUG_WORDS) hints.push(`Höchstens ${MAX_SLUG_WORDS} Wörter verwenden.`);
	if (words.length < 2 && type !== 'glossar') hints.push('Mindestens zwei Wörter verwenden.');
	if (fillers.length > 0) hints.push(`Füllwörter weglassen: ${[...new Set(fillers)].join(', ')}.`);
	if (/(^|-)(19|20)\d\d-(0[1-9]|1[0-2])(-|$)/.test(slug)) hints.push('Kein Datum verwenden.');
	return hints;
}

export const isPlaceholderTitle = (title: string) => title.trim().toLowerCase() === 'neuer entwurf';

/** Only hints. An empty title is left to the required-field checks. */
export function titleHints(title: string): string[] {
	const text = title.trim();
	if (isPlaceholderTitle(text)) return ['Der Titel ist noch der Platzhalter eines neuen Entwurfs.'];
	const hints: string[] = [];
	if (text.length > MAX_TITLE_CHARS) {
		hints.push(`Höchstens ${MAX_TITLE_CHARS} Zeichen verwenden (jetzt ${text.length}).`);
	}
	if (text.includes('!')) hints.push('Sachlich formulieren, ohne Ausrufezeichen.');
	return hints;
}

// „z. B.“, „Nr. 5“ and „6. Dezember“ do not end a sentence.
const ABBREVIATION =
	/(?:^|[^\p{L}\p{N}])(?:\p{L}|\d{1,2}|abb|abs|art|bsp|bzw|ca|dr|engl|etc|evtl|ggf|inkl|max|min|mind|nr|prof|sog|st|usw|vgl)\.$/iu;

export function countSentences(text: string): number {
	const plain = text.replace(/\s+/g, ' ').trim();
	if (!plain) return 0;
	const ends = [...plain.matchAll(/[.!?…]+[)"“”«»’']* (?=[("„“«»]*[\p{Lu}\p{N}])/gu)].filter(
		({ index }) => !ABBREVIATION.test(plain.slice(Math.max(0, index - 10), index + 1))
	);
	return ends.length + 1;
}

/** Only hints. An empty excerpt is left to the required-field checks, the glossary uses `short` instead. */
export function excerptHints(excerpt: string): string[] {
	const text = excerpt.replace(/\s+/g, ' ').trim();
	if (!text) return [];
	const hints: string[] = [];
	if (text.length < MIN_EXCERPT_CHARS) {
		hints.push(`Mindestens ${MIN_EXCERPT_CHARS} Zeichen verwenden (jetzt ${text.length}).`);
	}
	if (text.length > MAX_EXCERPT_CHARS) {
		hints.push(`Höchstens ${MAX_EXCERPT_CHARS} Zeichen verwenden (jetzt ${text.length}).`);
	}
	if (countSentences(text) > MAX_EXCERPT_SENTENCES) {
		hints.push(`Höchstens ${MAX_EXCERPT_SENTENCES} Sätze verwenden.`);
	}
	return hints;
}

/** Why a slug cannot be linked as related content, or null. */
export function relatedProblem(
	slug: string,
	ownSlug: string,
	existing: Pick<ReadonlySet<string>, 'has'>
): string | null {
	if (slug === ownSlug) return 'Ein Beitrag kann nicht mit sich selbst verknüpft werden.';
	return existing.has(slug) ? null : `Einen Beitrag mit dem Slug „${slug}“ gibt es nicht.`;
}

export const tagKey = (tag: string) => tag.toLowerCase().replace(/[\s_-]+/g, '');

/** Finds a tag that differs at most in case, spaces, hyphens or underscores. */
export function findSameTag(tag: string, known: readonly string[]): string | undefined {
	return (
		known.find((k) => k.toLowerCase() === tag.toLowerCase()) ??
		known.find((k) => tagKey(k) === tagKey(tag))
	);
}
