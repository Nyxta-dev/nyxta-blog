/**
 * Cleans Tiptap Markdown serializer artifacts such as standalone `&nbsp;`
 * lines emitted for empty paragraphs and redundant consecutive blank lines.
 */
export function cleanEditorMarkdown(raw: string): string {
	return raw
		.replace(/\r\n/g, '\n')
		.replace(/^[ \t]*(?:&nbsp;|\u00a0)[ \t]*$/gm, '')
		.replace(/\n{3,}/g, '\n\n')
		.trimEnd();
}
