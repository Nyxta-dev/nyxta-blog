import { getSchema } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { MarkdownManager } from '@tiptap/markdown';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { Marked } from 'marked';
import { canReplaceQuote } from '#lib/commentHighlights';
import { MAX_SUGGESTION_CHARS } from './db';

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

/** An editor applies the suggestion with one click, so it must fit the passage exactly as stored. */
export function assertSuggestionFits(doc: ProseMirrorNode, quote: string, suggestion: string): void {
	if (!suggestion) {
		throw new Error('Der Vorschlag ist leer. Bitte einen Ersatztext angeben oder suggestion weglassen.');
	}
	if (suggestion.length > MAX_SUGGESTION_CHARS) {
		throw new Error(
			`Der Vorschlag ist mit ${suggestion.length} Zeichen zu lang (maximal ${MAX_SUGGESTION_CHARS}). Bitte eine kürzere Textstelle wählen.`
		);
	}
	if (suggestion === quote) {
		throw new Error('Der Vorschlag ist gleich dem Zitat und würde nichts ändern.');
	}
	if (!canReplaceQuote(doc, quote)) {
		throw new Error(
			'Das Zitat reicht über mehrere Absätze oder enthält einen Umbruch oder ein Bild und lässt sich so nicht ersetzen. Bitte je Absatz einen eigenen Vorschlag anlegen.'
		);
	}
}
