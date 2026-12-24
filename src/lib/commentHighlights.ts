import { Extension, type Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { safeLinkUrl } from './linkUrl';

export interface CommentHighlightItem {
	id: string;
	quote: string;
	resolved: boolean;
	kind?: 'comment' | 'spellcheck';
}

interface CommentHighlightMeta {
	comments: CommentHighlightItem[];
	activeCommentId: string | null;
	pendingQuote: string;
}

interface CommentHighlightPluginState extends CommentHighlightMeta {
	decorations: DecorationSet;
}

export const COMMENT_HIGHLIGHTS_KEY = new PluginKey<CommentHighlightPluginState>('commentHighlights');

interface NormalizedDocIndex {
	text: string;
	lowerText: string;
	positions: number[];
}

function buildNormalizedDocIndex(doc: ProseMirrorNode): NormalizedDocIndex {
	const chars: string[] = [];
	const positions: number[] = [];
	let prevWasSpace = true;

	doc.descendants((node, pos) => {
		if (node.isText && node.text) {
			for (let i = 0; i < node.text.length; i++) {
				const ch = node.text[i];
				if (/\s/.test(ch)) {
					if (!prevWasSpace) {
						chars.push(' ');
						positions.push(pos + i);
						prevWasSpace = true;
					}
				} else {
					chars.push(ch);
					positions.push(pos + i);
					prevWasSpace = false;
				}
			}
			return false;
		}
		if (node.isBlock && chars.length > 0 && !prevWasSpace) {
			chars.push(' ');
			positions.push(-1);
			prevWasSpace = true;
		}
		return true;
	});

	const text = chars.join('');
	return {
		text,
		lowerText: text.toLowerCase(),
		positions
	};
}

/** Counts matches the way `findQuoteRange` searches: exact spelling first, then ignoring case. */
export function countQuoteMatches(
	doc: ProseMirrorNode,
	rawQuote: string,
	exactOnly = false
): number {
	const q = rawQuote.replace(/\s+/g, ' ').trim();
	if (!q) return 0;
	const index = buildNormalizedDocIndex(doc);
	const count = (text: string, needle: string) => {
		let matches = 0;
		for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + 1)) matches += 1;
		return matches;
	};
	return count(index.text, q) || (exactOnly ? 0 : count(index.lowerText, q.toLowerCase()));
}

function findQuoteRange(
	index: NormalizedDocIndex,
	rawQuote: string,
	docSize: number
): { from: number; to: number } | null {
	const q = rawQuote.replace(/\s+/g, ' ').trim();
	if (!q) return null;

	let matchIdx = index.text.indexOf(q);
	if (matchIdx === -1) {
		matchIdx = index.lowerText.indexOf(q.toLowerCase());
	}
	if (matchIdx === -1) return null;

	let startIdx = matchIdx;
	const endLimit = matchIdx + q.length - 1;
	while (startIdx <= endLimit && index.positions[startIdx] < 0) startIdx += 1;
	let endIdx = endLimit;
	while (endIdx >= startIdx && index.positions[endIdx] < 0) endIdx -= 1;

	if (startIdx > endIdx) return null;
	const from = index.positions[startIdx];
	const to = index.positions[endIdx] + 1;
	if (from < 0 || to <= from || to > docSize) return null;
	return { from, to };
}

/** Text around the first match of the quote, or null if the document no longer contains it. */
export function quoteContext(
	doc: ProseMirrorNode,
	rawQuote: string,
	chars: number
): { before: string; after: string } | null {
	const range = findQuoteRange(buildNormalizedDocIndex(doc), rawQuote, doc.content.size);
	if (!range) return null;
	const text = (from: number, to: number) => doc.textBetween(from, to, '\n', ' ').trim();
	return {
		before: text(Math.max(0, range.from - chars), range.from),
		after: text(range.to, Math.min(doc.content.size, range.to + chars))
	};
}

function buildDecorations(doc: ProseMirrorNode, state: CommentHighlightMeta): DecorationSet {
	const visibleComments = state.comments.filter(
		(c) => c.quote.trim().length > 0 && (!c.resolved || c.id === state.activeCommentId)
	);
	const pending = state.pendingQuote.trim();
	if (visibleComments.length === 0 && !pending) {
		return DecorationSet.empty;
	}

	const index = buildNormalizedDocIndex(doc);
	const docSize = doc.content.size;
	const decorations: Decoration[] = [];

	for (const comment of visibleComments) {
		const range = findQuoteRange(index, comment.quote, docSize);
		if (!range) continue;
		const isActive = comment.id === state.activeCommentId;
		const isSpellcheck = comment.kind === 'spellcheck';
		const classes = [
			'comment-highlight',
			isSpellcheck ? 'comment-highlight--spellcheck' : '',
			isActive ? 'comment-highlight--active' : '',
			comment.resolved ? 'comment-highlight--resolved' : ''
		]
			.filter(Boolean)
			.join(' ');
		decorations.push(
			Decoration.inline(
				range.from,
				range.to,
				{
					class: classes,
					'data-comment-id': comment.id,
					title: isSpellcheck ? 'Korrekturvorschlag anzeigen' : 'Kommentar anzeigen'
				},
				{ commentId: comment.id }
			)
		);
	}

	if (pending) {
		const range = findQuoteRange(index, pending, docSize);
		if (range) {
			decorations.push(
				Decoration.inline(range.from, range.to, {
					class: 'comment-highlight comment-highlight--pending'
				})
			);
		}
	}

	return decorations.length > 0 ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}

export const CommentHighlights = Extension.create({
	name: 'commentHighlights',

	addProseMirrorPlugins() {
		return [
			new Plugin<CommentHighlightPluginState>({
				key: COMMENT_HIGHLIGHTS_KEY,
				state: {
					init(): CommentHighlightPluginState {
						return {
							comments: [],
							activeCommentId: null,
							pendingQuote: '',
							decorations: DecorationSet.empty
						};
					},
					apply(tr, prev): CommentHighlightPluginState {
						const meta = tr.getMeta(COMMENT_HIGHLIGHTS_KEY) as CommentHighlightMeta | undefined;
						if (meta) {
							return {
								...meta,
								decorations: buildDecorations(tr.doc, meta)
							};
						}
						if (tr.docChanged) {
							return {
								...prev,
								decorations: buildDecorations(tr.doc, prev)
							};
						}
						return prev;
					}
				},
				props: {
					decorations(editorState) {
						return COMMENT_HIGHLIGHTS_KEY.getState(editorState)?.decorations ?? DecorationSet.empty;
					}
				}
			})
		];
	}
});

export function updateCommentHighlights(
	editor: Editor,
	comments: CommentHighlightItem[],
	activeCommentId: string | null,
	pendingQuote = ''
) {
	if (editor.isDestroyed) return;
	const tr = editor.state.tr.setMeta(COMMENT_HIGHLIGHTS_KEY, {
		comments,
		activeCommentId,
		pendingQuote
	} satisfies CommentHighlightMeta);
	editor.view.dispatch(tr);
}

export function commentRangesAt(
	state: EditorState,
	pos: number
): Array<{ commentId: string; from: number; to: number }> {
	const marks = COMMENT_HIGHLIGHTS_KEY.getState(state)?.decorations.find(pos, pos) ?? [];
	return marks.map(({ from, to, spec }) => ({ commentId: spec.commentId, from, to }));
}

/**
 * Replaces the first matching quoted passage inside a single textblock in the editor.
 * With `exactlyOnce`, only if no other passage could be meant.
 */
export function replaceQuoteInEditor(
	editor: Editor,
	rawQuote: string,
	replacement: string,
	exactlyOnce: boolean,
	linkUrl: string | null = null
): boolean {
	if (editor.isDestroyed) return false;
	const { doc } = editor.state;
	if (exactlyOnce && countQuoteMatches(doc, rawQuote, true) !== 1) return false;
	const range = findQuoteRange(buildNormalizedDocIndex(doc), rawQuote, doc.content.size);
	return range ? replaceRangeInEditor(editor, range, replacement, linkUrl) : false;
}

/** True if the passage is plain text within one textblock, so a suggestion can replace it. */
function canReplaceRange(doc: ProseMirrorNode, range: { from: number; to: number }): boolean {
	if (!doc.resolve(range.from).sameParent(doc.resolve(range.to))) return false;

	let hasNonTextLeaf = false;
	doc.nodesBetween(range.from, range.to, (node) => {
		if (node.isLeaf && !node.isText) {
			hasNonTextLeaf = true;
			return false;
		}
		return true;
	});
	return !hasNonTextLeaf;
}

export function canReplaceQuote(doc: ProseMirrorNode, rawQuote: string): boolean {
	const range = findQuoteRange(buildNormalizedDocIndex(doc), rawQuote, doc.content.size);
	return range !== null && canReplaceRange(doc, range);
}

/** True if the whole passage can become a link; code cannot. */
function canLinkRange(doc: ProseMirrorNode, range: { from: number; to: number }): boolean {
	const { link } = doc.type.schema.marks;
	if (!link) return false;
	let allowed = true;
	doc.nodesBetween(range.from, range.to, (node, _pos, parent) => {
		if (!node.isText) return;
		const excluded = node.marks.some((mark) => mark.type !== link && mark.type.excludes(link));
		if (excluded || !parent?.type.allowsMarkType(link)) allowed = false;
	});
	return allowed;
}

export function canLinkQuote(doc: ProseMirrorNode, rawQuote: string): boolean {
	const range = findQuoteRange(buildNormalizedDocIndex(doc), rawQuote, doc.content.size);
	return range !== null && canLinkRange(doc, range);
}

/**
 * Replaces a passage inside a single textblock and, with `linkUrl`, links it in the same step.
 * If only the link is new, the text and its formatting stay as they are.
 * Preserves inline marks, Undo history, and Yjs collaboration sync.
 */
export function replaceRangeInEditor(
	editor: Editor,
	range: { from: number; to: number },
	replacement: string,
	linkUrl: string | null = null
): boolean {
	const { doc, schema, tr } = editor.state;
	const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();
	const nextText = collapse(replacement);
	if (!nextText || !canReplaceRange(doc, range)) return false;
	if (linkUrl === null) {
		editor.view.dispatch(tr.insertText(nextText, range.from, range.to));
		return true;
	}

	const href = safeLinkUrl(linkUrl);
	if (!href || !canLinkRange(doc, range)) return false;
	let { to } = range;
	if (collapse(doc.textBetween(range.from, range.to)) !== nextText) {
		tr.insertText(nextText, range.from, range.to);
		to = range.from + nextText.length;
	}
	tr.addMark(range.from, to, schema.marks.link.create({ href }));
	// Otherwise the editor could link an address in the text to somewhere else.
	editor.view.dispatch(tr.setMeta('preventAutolink', true));
	return true;
}
