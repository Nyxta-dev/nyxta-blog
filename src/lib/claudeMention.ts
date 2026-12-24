import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';
import type { PostComment } from '#lib/server/db';
import { canReplaceQuote, countQuoteMatches } from './commentHighlights';

export const CLAUDE_MENTION = '@claude';
const MAX_QUOTE_CHARS = 280;

/** The instruction of a text that starts with the mention, or null. */
export function mentionTask(text: string): string | null {
	const match = text.match(/^\s*@claude(?=[\s:,])[\s:,]*(\S[\s\S]*)$/i);
	return match ? match[1].trim() : null;
}

/**
 * The instruction in a comment that Claude has not answered yet.
 * Text from the connector or from the AI spell check never counts: it must not cause paid requests.
 */
export function openTask(comment: PostComment): string | null {
	if (comment.resolved || !comment.quote) return null;
	for (const reply of comment.replies.toReversed()) {
		if (reply.ai) return null;
		const task = reply.via_connector ? null : mentionTask(reply.body);
		if (task) return task;
	}
	return comment.via_connector || comment.kind === 'spellcheck' ? null : mentionTask(comment.body);
}

const wholeWord = (words: string, flags = 'iu') =>
	new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})`, flags);
const SEARCH = wholeWord(
	'(?:her|r)?aus(?:zu)?such(?:en?|t)|such(?:en?|t)?|(?:web|internet|online)suche|recherch\\p{L}*|google\\p{L}*'
);
const SOURCE_WORDS =
	'(?:web|quellen|hersteller)?link|(?:web|quellen|hersteller)links|verlink\\p{L}*|(?:primär)?quellen?(?:angaben?)?|belege?|url|webadresse';
const SOURCE = wholeWord(SOURCE_WORDS);
// In lower case the word means the direction.
const LINKS = wholeWord('Links', 'u');
const REFUSED = wholeWord(
	`(?:ohne|kein\\p{L}*|nicht)\\s+(?:\\p{L}+\\s+)?(?:${SOURCE_WORDS}|links|such(?:en?|t)?)`,
	'giu'
);
const REMOVES = /(?<!\p{L})(?:entfern|lösch|streich)/iu;

/** True if the instruction itself asks for a link, a source or a search; only then may Claude search. */
export function asksForSearch(task: string): boolean {
	const wanted = task.replace(REFUSED, ' ');
	return SEARCH.test(wanted) || (!REMOVES.test(wanted) && (SOURCE.test(wanted) || LINKS.test(wanted)));
}

/** True if Markdown outside of code still contains a mention with an instruction. */
export function hasMentionInText(markdown: string): boolean {
	const text = markdown.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '');
	return /(?:^|\s)@claude[ \t:,]+[^\s:,]/i.test(text);
}

/** Start of a mention that typing `text` at `pos` completes; not in code, links or addresses. */
export function completedMention(state: EditorState, pos: number, text: string): number | null {
	const $pos = state.doc.resolve(pos);
	if (!$pos.parent.isTextblock || $pos.parent.type.spec.code) return null;
	const before = $pos.parent.textBetween(0, $pos.parentOffset, undefined, '\n');
	if (!/(?:^|\s)@claude[:,]?\s$/i.test(before + text)) return null;
	const start = $pos.start() + (before + text).lastIndexOf('@');
	const { code, link } = state.schema.marks;
	if (start >= pos) return pos;
	const marked = [code, link].some((mark) => mark && state.doc.rangeHasMark(start, pos, mark));
	return marked ? null : start;
}

// The segmenter also splits after these, although the sentence goes on.
const ABBREVIATION =
	/(?:^|[\s.(])(?:\p{L}|\d{1,2}|Abs|Art|bspw|bzw|ca|Dr|evtl|ggf|inkl|max|min|Mio|Mrd|Nr|Prof|sog|vgl)\.\s*$/iu;

function lastSentence(text: string): string {
	const sentences: string[] = [];
	for (const { segment } of new Intl.Segmenter('de', { granularity: 'sentence' }).segment(text)) {
		if (sentences.length > 0 && ABBREVIATION.test(sentences.at(-1) ?? '')) {
			sentences[sentences.length - 1] += segment;
		} else {
			sentences.push(segment);
		}
	}
	return sentences.findLast((sentence) => sentence.trim())?.trim() ?? '';
}

/** The sentence before a position, if need be from an earlier paragraph. */
export function sentenceBefore(doc: ProseMirrorNode, pos: number): string {
	let sentence = '';
	doc.nodesBetween(0, pos, (node, start) => {
		if (!node.isTextblock) return true;
		if (!node.type.spec.code) {
			const end = Math.min(node.content.size, pos - start - 1);
			sentence = lastSentence(node.textBetween(0, Math.max(0, end), undefined, '\n')) || sentence;
		}
		return false;
	});
	return sentence.replace(/\s+/g, ' ');
}

/** Why Claude could not suggest a new wording for this passage, or an empty string. */
export function passageProblem(doc: ProseMirrorNode, quote: string): string {
	if (!quote) return 'Davor steht kein Text, für den der Auftrag gelten kann.';
	if (quote.length > MAX_QUOTE_CHARS) {
		return `Die Stelle ist zu lang (höchstens ${MAX_QUOTE_CHARS} Zeichen). Bitte eine kürzere markieren.`;
	}
	if (countQuoteMatches(doc, quote, true) !== 1) {
		return 'Die Stelle kommt mehrmals vor. Bitte mehr umgebenden Text markieren.';
	}
	return canReplaceQuote(doc, quote)
		? ''
		: 'Die Stelle reicht über mehrere Absätze oder enthält einen Umbruch oder ein Bild. Bitte eine kürzere markieren.';
}
