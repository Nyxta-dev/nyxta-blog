import type { ContentType } from './contentModel';

/** Shared by the CMS hints, the AI suggestions and the MCP connector. */
export const MAX_SLUG_CHARS = 60;
export const MAX_SLUG_WORDS = 6;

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

const tagKey = (tag: string) => tag.toLowerCase().replace(/[\s_-]+/g, '');

/** Finds a tag that differs at most in case, spaces, hyphens or underscores. */
export function findSameTag(tag: string, known: readonly string[]): string | undefined {
	return (
		known.find((k) => k.toLowerCase() === tag.toLowerCase()) ??
		known.find((k) => tagKey(k) === tagKey(tag))
	);
}
