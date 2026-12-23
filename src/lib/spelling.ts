import { Extension, type Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

export interface SpellingFinding {
	offset: number;
	length: number;
	suggestions: string[];
}

/** A place in the text that can be found again after others edited the document. */
export interface TextSpot {
	blockText: string;
	offset: number;
	length: number;
	pos: number;
}

interface SpellingState {
	/** Findings by paragraph text, so they survive edits elsewhere and collaborative updates. */
	findings: Map<string, SpellingFinding[]>;
	ignored: Set<string>;
	/** True while the service answers; only then the browser's own spell check is off. */
	active: boolean;
	decorations: DecorationSet;
}

type SpellingMeta =
	| { type: 'results'; results: Map<string, SpellingFinding[]> }
	| { type: 'unavailable' }
	| { type: 'ignore'; word: string };

export type CheckSpelling = (
	texts: string[],
	signal: AbortSignal
) => Promise<SpellingFinding[][]>;

const SPELLING_KEY = new PluginKey<SpellingState>('spelling');
const CHECK_DELAY_MS = 1000;
const MAX_BATCH_CHARS = 20_000;
const LEAF = '\ufffc';
const LEADING_PUNCT = /^[("'[<«„]+/;
const TRAILING_PUNCT = '.,;:!?)"\']>»“';
const HOST_LABEL_RE = /^[\w-]+$/;
const TLD_RE = /^[a-z]{2,}$/;

function isDomainWithPath(token: string): boolean {
	if (!token.includes('.')) return false;
	const slash = token.indexOf('/');
	const host = slash === -1 ? token : token.slice(0, slash);
	const labels = host.split('.');
	return (
		labels.length >= 2 &&
		TLD_RE.test(labels[labels.length - 1]) &&
		labels.every((label) => HOST_LABEL_RE.test(label))
	);
}

function isEmail(token: string): boolean {
	const at = token.indexOf('@');
	if (at <= 0 || at !== token.lastIndexOf('@')) return false;
	const domain = token.slice(at + 1);
	const dot = domain.indexOf('.');
	return dot > 0 && dot < domain.length - 1 && !domain.includes('..');
}

/** Linear-time URL/email blanking so adversarial inputs cannot freeze the editor. */
function blankUrlsAndEmails(text: string): string {
	return text.replace(/\S+/g, (raw) => {
		const lead = LEADING_PUNCT.exec(raw)?.[0].length ?? 0;
		// A loop, because a regex anchored at the end is quadratic on long runs of punctuation.
		let end = raw.length;
		while (end > lead && TRAILING_PUNCT.includes(raw[end - 1])) end--;
		const core = raw.slice(lead, end);
		if (!core) return raw;
		if (/^(?:https?:\/\/|www\.)/i.test(core) || isEmail(core) || isDomainWithPath(core)) {
			return raw.slice(0, lead) + ' '.repeat(core.length) + raw.slice(end);
		}
		return raw;
	});
}

function blockText(block: ProseMirrorNode): string {
	return block.textBetween(0, block.content.size, undefined, LEAF);
}

/** Paragraph text with inline code, URLs and embedded nodes blanked out; offsets stay the same. */
export function checkableText(block: ProseMirrorNode): string {
	if (block.type.spec.code) return '';
	let text = '';
	block.forEach((node) => {
		const skip = !node.isText || node.marks.some((m) => m.type.spec.code);
		text += skip ? ' '.repeat(node.nodeSize) : node.text;
	});
	return blankUrlsAndEmails(text);
}

function buildDecorations(
	doc: ProseMirrorNode,
	{ findings, ignored }: Pick<SpellingState, 'findings' | 'ignored'>,
	previous: DecorationSet
): DecorationSet {
	const decorations: Decoration[] = [];
	doc.descendants((block, pos) => {
		if (!block.isTextblock) return true;
		const start = pos + 1;
		const text = checkableText(block);
		const add = (offset: number, word: string, suggestions: string[]) => {
			if (ignored.has(word)) return;
			decorations.push(
				Decoration.inline(
					start + offset,
					start + offset + word.length,
					{ class: 'spelling-error' },
					{ word, suggestions }
				)
			);
		};
		const known = findings.get(text);
		if (known) {
			for (const f of known) {
				add(f.offset, text.slice(f.offset, f.offset + f.length), f.suggestions);
			}
		} else {
			// The paragraph was just edited: keep the marks of untouched words until the next check.
			for (const old of previous.find(start, start + block.content.size)) {
				const offset = old.from - start;
				if (text.slice(offset, old.to - start) === old.spec.word) {
					add(offset, old.spec.word, old.spec.suggestions);
				}
			}
		}
		return false;
	});
	return DecorationSet.create(doc, decorations);
}

function uncheckedTexts(state: EditorState): string[] {
	const findings = SPELLING_KEY.getState(state)!.findings;
	const texts = new Set<string>();
	let chars = 0;
	state.doc.descendants((block) => {
		if (!block.isTextblock) return true;
		const text = checkableText(block);
		if (/\p{L}/u.test(text) && !findings.has(text) && (!chars || chars < MAX_BATCH_CHARS)) {
			texts.add(text);
			chars += text.length;
		}
		return false;
	});
	return [...texts];
}

/** Checks changed paragraphs a second after the last edit and marks misspellings as decorations. */
export const Spelling = Extension.create<{ check: CheckSpelling | null }>({
	name: 'spelling',

	addOptions() {
		return { check: null };
	},

	addProseMirrorPlugins() {
		const { check } = this.options;

		function startChecking(view: EditorView) {
			const abort = new AbortController();
			let timer: ReturnType<typeof setTimeout>;
			let running = false;

			const schedule = () => {
				clearTimeout(timer);
				timer = setTimeout(() => void run(), CHECK_DELAY_MS);
			};
			const run = async () => {
				if (running || view.composing) return schedule();
				const texts = uncheckedTexts(view.state);
				if (texts.length === 0) return;
				running = true;
				let meta: SpellingMeta;
				try {
					const found = await check!(texts, abort.signal);
					meta = { type: 'results', results: new Map(texts.map((t, i) => [t, found[i] ?? []])) };
				} catch {
					meta = { type: 'unavailable' };
				}
				running = false;
				if (abort.signal.aborted) return;
				view.dispatch(view.state.tr.setMeta(SPELLING_KEY, meta));
				if (meta.type === 'results') void run();
			};

			schedule();
			return {
				update(_view: EditorView, before: EditorState) {
					if (before.doc !== view.state.doc) schedule();
				},
				destroy() {
					clearTimeout(timer);
					abort.abort();
				}
			};
		}

		return [
			new Plugin<SpellingState>({
				key: SPELLING_KEY,
				state: {
					init: () => ({
						findings: new Map(),
						ignored: new Set(),
						active: false,
						decorations: DecorationSet.empty
					}),
					apply(tr, prev) {
						const meta = tr.getMeta(SPELLING_KEY) as SpellingMeta | undefined;
						if (!meta && !tr.docChanged) return prev;
						if (
							!meta &&
							!prev.active &&
							prev.findings.size === 0 &&
							prev.decorations === DecorationSet.empty
						) {
							return prev;
						}
						let { findings, ignored, active } = prev;
						if (meta?.type === 'results') {
							findings = new Map([...findings, ...meta.results]);
							active = true;
						} else if (meta?.type === 'unavailable') {
							return { findings: new Map(), ignored, active: false, decorations: DecorationSet.empty };
						} else if (meta?.type === 'ignore') {
							ignored = new Set([...ignored, meta.word]);
						}
						const previous = prev.decorations.map(tr.mapping, tr.doc);
						return {
							findings,
							ignored,
							active,
							decorations: buildDecorations(tr.doc, { findings, ignored }, previous)
						};
					}
				},
				props: {
					decorations: (state) => SPELLING_KEY.getState(state)?.decorations,
					attributes: (state) => ({
						spellcheck: SPELLING_KEY.getState(state)?.active ? 'false' : 'true'
					})
				},
				...(check ? { view: startChecking } : {})
			})
		];
	}
});

/** Hides a word in this editor. shortcut: lasts until the post is reopened, store it per post if editors ask. */
export function ignoreWord(editor: Editor, word: string) {
	editor.view.dispatch(
		editor.state.tr.setMeta(SPELLING_KEY, { type: 'ignore', word } satisfies SpellingMeta)
	);
}

export function misspellingAt(state: EditorState, pos: number) {
	const mark = SPELLING_KEY.getState(state)?.decorations.find(pos, pos)[0];
	if (!mark) return null;
	return {
		from: mark.from,
		to: mark.to,
		word: mark.spec.word as string,
		suggestions: mark.spec.suggestions as string[]
	};
}

export function wordAt(doc: ProseMirrorNode, pos: number): string {
	const $pos = doc.resolve(pos);
	const text = blockText($pos.parent);
	const before = text.slice(0, $pos.parentOffset).match(/[\p{L}\p{N}-]*$/u)![0];
	const after = text.slice($pos.parentOffset).match(/^[\p{L}\p{N}-]*/u)![0];
	return before + after;
}

export function rememberSpot(doc: ProseMirrorNode, from: number, to: number): TextSpot {
	const $from = doc.resolve(from);
	return {
		blockText: blockText($from.parent),
		offset: $from.parentOffset,
		length: to - from,
		pos: from
	};
}

/** Finds the spot again; among identical paragraphs the one closest to the old position wins. */
export function locateSpot(
	doc: ProseMirrorNode,
	spot: TextSpot
): { from: number; to: number } | null {
	let best: number | null = null;
	doc.descendants((block, pos) => {
		if (!block.isTextblock) return true;
		if (blockText(block) === spot.blockText) {
			const from = pos + 1 + spot.offset;
			if (best === null || Math.abs(from - spot.pos) < Math.abs(best - spot.pos)) best = from;
		}
		return false;
	});
	return best === null ? null : { from: best, to: best + spot.length };
}
