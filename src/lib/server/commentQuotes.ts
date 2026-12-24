import { getSchema } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { MarkdownManager } from '@tiptap/markdown';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { Marked } from 'marked';
import { canLinkQuote, canReplaceQuote, countQuoteMatches } from '#lib/commentHighlights';
import { getEditablePostFields } from '#lib/contentModel';
import { safeLinkUrl } from '#lib/linkUrl';
import { listPostComments, MAX_SUGGESTION_CHARS, type Post } from './db';

export const MAX_QUOTE_CHARS = 280;

// Same content nodes as NotionEditor, so quotes are searched in the text the editor shows.
const editorExtensions = [
	StarterKit,
	Image,
	TableKit,
	TaskList,
	TaskItem.configure({ nested: true })
];
const editorSchema = getSchema(editorExtensions);
const editorMarkdown = new MarkdownManager({
	// Own instance: the manager registers tokenizers that must not reach the public renderer.
	marked: new Marked() as never,
	markedOptions: { gfm: true },
	extensions: editorExtensions
});

export function parseEditorDoc(bodyMd: string): ProseMirrorNode {
	return editorSchema.nodeFromJSON(editorMarkdown.parse(bodyMd));
}

export const collapseSpaces = (text: string) => text.replace(/\s+/g, ' ').trim();

export function assertQuoteIsUnique(doc: ProseMirrorNode, quote: string): void {
	if (quote.length > MAX_QUOTE_CHARS) {
		throw new Error(
			`Das Zitat ist mit ${quote.length} Zeichen zu lang (maximal ${MAX_QUOTE_CHARS}). Bitte eine kürzere Textstelle wählen.`
		);
	}
	const matches = countQuoteMatches(doc, quote);
	if (matches === 0) {
		throw new Error(
			'Das Zitat kommt im Beitrag nicht vor. Bitte den sichtbaren Text wörtlich und ohne Markdown-Zeichen zitieren.'
		);
	}
	if (matches > 1) {
		throw new Error(
			`Das Zitat kommt im Beitrag ${matches}-mal vor. Bitte mehr umgebenden Text zitieren, damit die Stelle eindeutig ist.`
		);
	}
}

/** Applying a suggestion needs one exact match, so no other passage can be replaced by mistake. */
export function assertQuoteIsReplaceable(doc: ProseMirrorNode, quote: string): void {
	assertQuoteIsUnique(doc, quote);
	if (countQuoteMatches(doc, quote, true) === 0) {
		throw new Error(
			'Das Zitat weicht in Groß- und Kleinschreibung vom Beitrag ab. Für einen Vorschlag muss es genau übereinstimmen.'
		);
	}
}

/** An editor applies the suggestion with one click, so it must fit the passage exactly as stored. */
export function assertSuggestionFits(
	doc: ProseMirrorNode,
	quote: string,
	suggestion: string,
	linkUrl: string | null = null
): void {
	if (!suggestion) {
		throw new Error('Der Vorschlag ist leer. Bitte einen Ersatztext angeben oder ihn weglassen.');
	}
	if (suggestion.length > MAX_SUGGESTION_CHARS) {
		throw new Error(
			`Der Vorschlag ist mit ${suggestion.length} Zeichen zu lang (maximal ${MAX_SUGGESTION_CHARS}). Bitte eine kürzere Textstelle wählen.`
		);
	}
	if (suggestion === quote && !linkUrl) {
		throw new Error('Der Vorschlag ist gleich dem Zitat und würde nichts ändern.');
	}
	if (!canReplaceQuote(doc, quote)) {
		throw new Error(
			'Das Zitat reicht über mehrere Absätze oder enthält einen Umbruch oder ein Bild und lässt sich so nicht ersetzen. Bitte je Absatz einen eigenen Vorschlag anlegen.'
		);
	}
	if (linkUrl && !canLinkQuote(doc, quote)) {
		throw new Error('Code lässt sich nicht verlinken. Bitte eine Textstelle ohne Code zitieren.');
	}
}

export interface CheckedSuggestion {
	suggestion: string;
	suggestion_url: string | null;
}

/** Checks a suggestion for a new comment and returns it as it will be stored. */
export function checkSuggestion(
	post: Post,
	rawQuote: string,
	/** Without it, only the link is new and the text stays as it is. */
	rawSuggestion: string | undefined,
	rawUrl?: string
): CheckedSuggestion {
	const quote = collapseSpaces(rawQuote);
	if (!quote) throw new Error('Ein Vorschlag braucht ein Zitat, das er ersetzen soll.');
	const suggestion = collapseSpaces(rawSuggestion ?? quote);
	const linkUrl = rawUrl === undefined ? null : safeLinkUrl(rawUrl);
	if (rawUrl !== undefined && !linkUrl) {
		throw new Error(
			'Die Link-Adresse ist nicht zulässig. Erlaubt sind nur öffentliche https-Adressen ohne Zugangsdaten und ohne Port.'
		);
	}
	const doc = parseEditorDoc(getEditablePostFields(post).body_md);
	assertQuoteIsReplaceable(doc, quote);
	assertSuggestionFits(doc, quote, suggestion, linkUrl);
	return { suggestion, suggestion_url: linkUrl };
}

/** The same for a reply, which replaces the suggestion of an open comment. */
export async function checkReplySuggestion(
	post: Post,
	commentId: string,
	rawSuggestion: string | undefined,
	rawUrl?: string
): Promise<CheckedSuggestion> {
	const comment = (await listPostComments(post.id)).find((c) => c.id === commentId);
	if (!comment) throw new Error('Kommentar nicht gefunden.');
	if (comment.resolved) {
		throw new Error('Der Kommentar ist schon erledigt. Bitte zuerst wieder öffnen.');
	}
	const doc = parseEditorDoc(getEditablePostFields(post).body_md);
	if (countQuoteMatches(doc, comment.quote) > 1) {
		throw new Error(
			'Die Textstelle dieses Kommentars kommt im Beitrag mehrmals vor. Bitte für den Vorschlag einen neuen Kommentar mit mehr umgebendem Text anlegen.'
		);
	}
	return checkSuggestion(post, comment.quote, rawSuggestion, rawUrl);
}
