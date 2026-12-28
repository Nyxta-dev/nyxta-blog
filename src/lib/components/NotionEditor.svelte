<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { Editor } from '@tiptap/core';
	import StarterKit from '@tiptap/starter-kit';
	import { Markdown } from '@tiptap/markdown';
	import Placeholder from '@tiptap/extension-placeholder';
	import Image from '@tiptap/extension-image';
	import { TextSelection } from '@tiptap/pm/state';
	import { TableKit } from '@tiptap/extension-table';
	import { TaskItem, TaskList } from '@tiptap/extension-list';
	import Collaboration, { isChangeOrigin } from '@tiptap/extension-collaboration';
	import CollaborationCaret from '@tiptap/extension-collaboration-caret';
	import {
		absolutePositionToRelativePosition,
		relativePositionToAbsolutePosition,
		ySyncPluginKey,
		yUndoPluginKey
	} from '@tiptap/y-tiptap';
	import * as Y from 'yjs';
	import type { Awareness } from 'y-protocols/awareness';
	import { latestPeerPosition, type CollabViewState } from '#lib/collabClient';
	import { loadWithoutUndo, watchUndoState } from '#lib/undoState';
	import { cleanEditorMarkdown } from '#lib/markdownClean';
	import {
		CLAUDE_MENTION,
		completedMention,
		passageProblem,
		sentenceBefore
	} from '#lib/claudeMention';
	import {
		commentRangesAt,
		CommentHighlights,
		replaceQuoteInEditor,
		replaceRangeInEditor,
		updateCommentHighlights
	} from '#lib/commentHighlights';
	import {
		ignoreWord,
		locateSpot,
		misspellingAt,
		rememberSpot,
		Spelling,
		wordAt,
		type CheckSpelling
	} from '#lib/spelling';
	import SpellingMenu, { type SpellingMenuItem } from './SpellingMenu.svelte';
	import type { DrawUploadMetaClient } from '#lib/drawTypes';
	import type { PostComment } from '#lib/server/db';

	interface SlashRange {
		from: number;
		to: number;
	}

	type SlashIconId =
		| 'h2'
		| 'h3'
		| 'h4'
		| 'bullet'
		| 'ordered'
		| 'todo'
		| 'code'
		| 'agent'
		| 'embed-use-case'
		| 'embed-regel'
		| 'quote'
		| 'table'
		| 'divider'
		| 'image'
		| 'drawing';

	interface SlashItem {
		id: SlashIconId;
		label: string;
		description: string;
		keywords: string[];
		action: (ed: Editor, range: SlashRange) => void;
	}

	let {
		value,
		docKey,
		uploading = false,
		drawEnabled = false,
		drawingUploads = {},
		refreshingUrl = null,
		collabDoc = null,
		collabProvider = null,
		collabUser = null,
		collabReady = true,
		comments = [],
		activeCommentId = null,
		pendingCommentQuote = '',
		spellingEnabled = false,
		onEditorReady,
		onchange,
		onUploadImage,
		onOpenDrawPicker,
		onEditDrawing,
		onCropDrawing,
		onRefreshDrawing,
		onUnlinkDrawing,
		onRequestComment,
		onCreateTask,
		onRequestGlossary,
		onSelectComment,
		onResolveComment,
		onNotice
	}: {
		value: string;
		docKey: string | number;
		uploading?: boolean;
		drawEnabled?: boolean;
		drawingUploads?: Record<string, DrawUploadMetaClient>;
		refreshingUrl?: string | null;
		collabDoc?: Y.Doc | null;
		collabProvider?: { awareness: Awareness } | null;
		collabUser?: { name: string; color: string } | null;
		collabReady?: boolean;
		comments?: PostComment[];
		activeCommentId?: string | null;
		pendingCommentQuote?: string;
		spellingEnabled?: boolean;
		onEditorReady?: () => void;
		onchange: (markdown: string, meta?: { isRemote?: boolean }) => void;
		onUploadImage: (file: File) => Promise<{ url: string; filename: string } | null>;
		onOpenDrawPicker?: () => void;
		onEditDrawing?: (meta: DrawUploadMetaClient) => void;
		onCropDrawing?: (meta: DrawUploadMetaClient) => void;
		onRefreshDrawing?: (meta: DrawUploadMetaClient) => void;
		onUnlinkDrawing?: (meta: DrawUploadMetaClient) => void;
		onRequestComment?: (quote: string) => void;
		/** Stores an instruction for Claude at a passage; true once it is saved. */
		onCreateTask?: (quote: string, instruction: string) => Promise<boolean>;
		onRequestGlossary?: (term: string) => void;
		onSelectComment?: (commentId: string) => void;
		onResolveComment?: (commentId: string) => void;
		onNotice?: (message: string) => void;
	} = $props();

	let rootEl: HTMLDivElement | undefined = $state();
	let chromeEl: HTMLDivElement | undefined = $state();
	let mountEl: HTMLDivElement | undefined = $state();
	let fileInputEl: HTMLInputElement | undefined = $state();

	let editor = $state<Editor | null>(null);
	let lastEmittedMd = '';
	let loadedDocKey: string | number | null = null;
	let savedInsertPos: number | null = null;

	let stopUndoWatch: (() => void) | undefined;

	// Editor reactive state snapshot (updated on transaction/selection)
	let activeState = $state({
		h2: false,
		h3: false,
		h4: false,
		bold: false,
		italic: false,
		strike: false,
		code: false,
		link: false,
		bulletList: false,
		orderedList: false,
		taskList: false,
		blockquote: false,
		codeBlock: false,
		table: false,
		image: false,
		canUndo: false,
		canRedo: false,
		codeLang: '',
		linkHref: '',
		imageSrc: '',
		imageAlt: '',
		imageTitle: ''
	});

	// Floating bubble selection toolbar
	let bubbleOpen = $state(false);
	let bubblePos = $state({ top: 48, left: 160 });
	let linkEditOpen = $state(false);
	let linkDraft = $state('');
	let linkInputEl: HTMLInputElement | undefined = $state();

	// Slash command menu
	let slashOpen = $state(false);
	let slashQuery = $state('');
	let slashIndex = $state(0);
	let slashPos = $state({ top: 0, left: 0 });
	let slashRange = $state<{ from: number; to: number } | null>(null);

	// Jump to a collaborator's position
	let viewShareTimer: ReturnType<typeof setTimeout> | null = null;
	let peerFlash = $state.raw<{ top: number; height: number; color: string } | null>(null);
	let peerFlashTimer: ReturnType<typeof setTimeout> | undefined;

	const CODE_LANG_PRESETS = ['bash', 'yaml', 'haproxy', 'nginx', 'ts', 'sql', 'dockerfile', 'agent'];

	const slashItems: SlashItem[] = [
		{
			id: 'h2',
			label: 'Überschrift 2',
			description: 'Großer Abschnitts-Titel',
			keywords: ['h2', 'heading', 'titel', 'ueberschrift', 'abschnitt'],
			action: (ed, range) => ed.chain().focus().deleteRange(range).setHeading({ level: 2 }).run()
		},
		{
			id: 'h3',
			label: 'Überschrift 3',
			description: 'Unterabschnitt',
			keywords: ['h3', 'heading', 'untertitel', 'ueberschrift'],
			action: (ed, range) => ed.chain().focus().deleteRange(range).setHeading({ level: 3 }).run()
		},
		{
			id: 'h4',
			label: 'Überschrift 4',
			description: 'Kleiner Zwischentitel',
			keywords: ['h4', 'heading', 'ueberschrift'],
			action: (ed, range) => ed.chain().focus().deleteRange(range).setHeading({ level: 4 }).run()
		},
		{
			id: 'bullet',
			label: 'Aufzählung',
			description: 'Einfache Stichpunktliste',
			keywords: ['liste', 'bullet', 'ul', 'punkte'],
			action: (ed, range) => ed.chain().focus().deleteRange(range).toggleBulletList().run()
		},
		{
			id: 'ordered',
			label: 'Nummerierte Liste',
			description: 'Schritt-für-Schritt-Reihenfolge',
			keywords: ['nummer', 'ordered', 'ol', 'schritte', '1'],
			action: (ed, range) => ed.chain().focus().deleteRange(range).toggleOrderedList().run()
		},
		{
			id: 'todo',
			label: 'Checkliste',
			description: 'Aufgaben mit abhakbaren Kästchen',
			keywords: ['todo', 'check', 'task', 'aufgaben', 'checkbox'],
			action: (ed, range) => ed.chain().focus().deleteRange(range).toggleTaskList().run()
		},
		{
			id: 'code',
			label: 'Codeblock',
			description: 'Konfiguration oder Shell-Befehle mit Kopier-Button',
			keywords: ['code', 'pre', 'bash', 'yaml', 'config', 'snippet'],
			action: (ed, range) =>
				ed.chain().focus().deleteRange(range).setCodeBlock({ language: 'bash' }).run()
		},
		{
			id: 'agent',
			label: 'Agent-Anweisung',
			description: 'Prompt-Box mit Button „Anweisungen für meinen Agent kopieren“',
			keywords: ['agent', 'ki', 'prompt', 'claude', 'codex', 'anweisung'],
			action: (ed, range) =>
				ed.chain().focus().deleteRange(range).setCodeBlock({ language: 'agent' }).run()
		},
		{
			id: 'embed-use-case',
			label: 'Use Case einbetten',
			description: 'Veröffentlichten Use Case inline als Karte einbinden',
			keywords: ['embed', 'einbetten', 'use-case', 'usecase', 'steckbrief'],
			action: (ed, range) =>
				ed
					.chain()
					.focus()
					.deleteRange(range)
					.insertContent('::embed[use-case/slug]')
					.run()
		},
		{
			id: 'embed-regel',
			label: 'Regel einbetten',
			description: 'Veröffentlichte Erkennungsregel samt Codeblock einbinden',
			keywords: ['embed', 'einbetten', 'regel', 'rule', 'sigma', 'kql', 'detection'],
			action: (ed, range) =>
				ed
					.chain()
					.focus()
					.deleteRange(range)
					.insertContent('::embed[regel/slug]')
					.run()
		},
		{
			id: 'quote',
			label: 'Zitat / Hinweis',
			description: 'Hervorgehobener Absatz mit Akzentlinie',
			keywords: ['zitat', 'quote', 'blockquote', 'hinweis', 'callout'],
			action: (ed, range) => ed.chain().focus().deleteRange(range).toggleBlockquote().run()
		},
		{
			id: 'table',
			label: 'Tabelle',
			description: '3×3-Tabelle mit Kopfzeile',
			keywords: ['tabelle', 'table', 'grid', 'matrix'],
			action: (ed, range) =>
				ed
					.chain()
					.focus()
					.deleteRange(range)
					.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
					.run()
		},
		{
			id: 'divider',
			label: 'Trennlinie',
			description: 'Horizontale Linie zwischen Abschnitten',
			keywords: ['linie', 'hr', 'divider', 'trenner'],
			action: (ed, range) => ed.chain().focus().deleteRange(range).setHorizontalRule().run()
		},
		{
			id: 'image',
			label: 'Bild hochladen',
			description: 'PNG, JPG, WebP oder GIF direkt einfügen',
			keywords: ['bild', 'image', 'foto', 'screenshot', 'upload'],
			action: (ed, range) => {
				ed.chain().focus().deleteRange(range).run();
				fileInputEl?.click();
			}
		},
		{
			id: 'drawing',
			label: 'Drawing aus Draw',
			description: 'Bestehendes Drawing importieren oder neu zeichnen',
			keywords: ['draw', 'drawing', 'excalidraw', 'diagramm', 'skizze', 'zeichnung', 'nyxcalidraw'],
			action: (ed, range) => {
				ed.chain().focus().deleteRange(range).run();
				savedInsertPos = ed.state.selection.from;
				onOpenDrawPicker?.();
			}
		}
	];

	const availableSlashItems = $derived(
		drawEnabled ? slashItems : slashItems.filter((item) => item.id !== 'drawing')
	);

	const filteredSlashItems = $derived.by(() => {
		const q = slashQuery.trim().toLowerCase();
		if (!q) return availableSlashItems;
		return availableSlashItems.filter(
			(item) =>
				item.label.toLowerCase().includes(q) ||
				item.description.toLowerCase().includes(q) ||
				item.keywords.some((k) => k.includes(q))
		);
	});

	const selectedDrawingMeta = $derived(
		activeState.image && activeState.imageSrc ? (drawingUploads[activeState.imageSrc] ?? null) : null
	);

	function clamp(val: number, min: number, max: number): number {
		return Math.max(min, Math.min(max, val));
	}

	function syncActiveState(ed: Editor) {
		const codeAttrs = ed.getAttributes('codeBlock') as { language?: string | null };
		const linkAttrs = ed.getAttributes('link') as { href?: string };
		const isImage = ed.isActive('image');
		const imgAttrs = isImage
			? (ed.getAttributes('image') as { src?: string; alt?: string; title?: string })
			: {};
		activeState = {
			h2: ed.isActive('heading', { level: 2 }),
			h3: ed.isActive('heading', { level: 3 }),
			h4: ed.isActive('heading', { level: 4 }),
			bold: ed.isActive('bold'),
			italic: ed.isActive('italic'),
			strike: ed.isActive('strike'),
			code: ed.isActive('code'),
			link: ed.isActive('link'),
			bulletList: ed.isActive('bulletList'),
			orderedList: ed.isActive('orderedList'),
			taskList: ed.isActive('taskList'),
			blockquote: ed.isActive('blockquote'),
			codeBlock: ed.isActive('codeBlock'),
			table: ed.isActive('table'),
			image: isImage,
			canUndo: ed.can().undo(),
			canRedo: ed.can().redo(),
			codeLang: codeAttrs.language || '',
			linkHref: linkAttrs.href || '',
			imageSrc: imgAttrs.src || '',
			imageAlt: imgAttrs.alt || '',
			imageTitle: imgAttrs.title || ''
		};
	}

	function updateSlashMenu(ed: Editor) {
		const { selection } = ed.state;
		if (!selection.empty || !rootEl || ed.isActive('codeBlock')) {
			slashOpen = false;
			slashRange = null;
			return;
		}
		const fromPos = selection.$from;
		if (!fromPos.parent.isTextblock) {
			slashOpen = false;
			slashRange = null;
			return;
		}
		const textBefore = fromPos.parent.textBetween(0, fromPos.parentOffset, undefined, '\ufffc');
		const match = textBefore.match(/(?:^|\s)\/([a-zA-Z0-9äöüÄÖÜß-]*)$/);
		if (!match) {
			slashOpen = false;
			slashRange = null;
			return;
		}

		const query = match[1] || '';
		const from = fromPos.pos - query.length - 1;
		const to = fromPos.pos;
		const coords = ed.view.coordsAtPos(fromPos.pos);
		const rootRect = rootEl.getBoundingClientRect();

		const menuWidth = 300;
		const menuEstHeight = 330;
		const maxLeft = Math.max(8, rootRect.width - menuWidth - 8);
		const left = clamp(coords.left - rootRect.left, 8, maxLeft);
		const spaceBelow = typeof window !== 'undefined' ? window.innerHeight - coords.bottom : 400;
		const flipAbove = spaceBelow < 260 && coords.top - rootRect.top > menuEstHeight + 48;
		const top = flipAbove
			? Math.max(46, coords.top - rootRect.top - menuEstHeight - 6)
			: coords.bottom - rootRect.top + 6;

		slashQuery = query;
		slashRange = { from, to };
		slashPos = { top, left };
		slashOpen = true;
		slashIndex = 0;
	}

	function updateBubbleMenu(ed: Editor) {
		if (!rootEl || !ed.isFocused) {
			if (!linkEditOpen) bubbleOpen = false;
			return;
		}
		const { selection } = ed.state;
		if (selection.empty || ed.isActive('codeBlock')) {
			if (!linkEditOpen) bubbleOpen = false;
			return;
		}
		const text = ed.state.doc.textBetween(selection.from, selection.to).trim();
		if (!text) {
			if (!linkEditOpen) bubbleOpen = false;
			return;
		}

		const start = ed.view.coordsAtPos(selection.from);
		const end = ed.view.coordsAtPos(selection.to);
		const rootRect = rootEl.getBoundingClientRect();
		const center = (start.left + end.right) / 2 - rootRect.left;
		const top = Math.max(46, Math.min(start.top, end.top) - rootRect.top - 46);
		const halfWidth = Math.min(250, Math.max(120, rootRect.width / 2 - 8));
		const left = clamp(center, halfWidth, Math.max(halfWidth, rootRect.width - halfWidth));

		bubblePos = { top, left };
		bubbleOpen = true;
	}

	let spellingMenu = $state<{
		pos: { top: number; left: number };
		suggestions: SpellingMenuItem[];
		actions: SpellingMenuItem[];
		explanation: string;
	} | null>(null);

	const checkSpelling: CheckSpelling = async (texts, signal) => {
		const res = await fetch('/api/spelling', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ texts }),
			signal
		});
		if (!res.ok) throw new Error(`Rechtschreibprüfung: ${res.status}`);
		return (await res.json()).results;
	};

	function closeSpellingMenu(refocus = true) {
		spellingMenu = null;
		if (refocus) editor?.commands.focus(undefined, { scrollIntoView: false });
	}

	/** Opens the menu for a marked word; returns false to leave the event to the browser. */
	function openSpellingMenu(ed: Editor, event: MouseEvent): boolean {
		if (event.ctrlKey || !rootEl) return false;
		const byMouse = event.button === 2;
		if (
			byMouse &&
			!(event.target as Element).closest?.(
				'.spelling-error, .comment-highlight--spellcheck:not(.comment-highlight--resolved)'
			)
		) {
			return false;
		}
		const pos = byMouse
			? ed.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
			: ed.state.selection.head;
		if (pos === undefined) return false;

		const typo = misspellingAt(ed.state, pos);
		const aiRange = commentRangesAt(ed.state, pos).find((r) =>
			comments.some((c) => c.id === r.commentId && c.kind === 'spellcheck' && !c.resolved)
		);
		const aiComment = aiRange && comments.find((c) => c.id === aiRange.commentId);
		const range = typo ?? aiRange;
		if (!range) return false;

		const word = typo?.word ?? wordAt(ed.state.doc, pos);
		// The AI finding is done once its whole passage is corrected or accepted.
		const resolveAi = () => aiComment && onResolveComment?.(aiComment.id);
		const aiIsSameWord =
			aiRange && ed.state.doc.textBetween(aiRange.from, aiRange.to).trim() === word;

		const suggestion = (label: string, from: number, to: number, resolves: boolean) => {
			const spot = rememberSpot(ed.state.doc, from, to);
			return {
				label,
				run: () => {
					closeSpellingMenu();
					const target = locateSpot(ed.state.doc, spot);
					if (!target || !replaceRangeInEditor(ed, target, label)) {
						onNotice?.('Textstelle wurde bereits verändert, bitte manuell prüfen');
					} else if (resolves) {
						resolveAi();
					}
				}
			};
		};
		const suggestions: SpellingMenuItem[] = [];
		// This menu has no room for the address, so suggestions with a link are applied in the panel.
		if (aiComment?.suggestion && !aiComment.suggestion_url && aiRange) {
			suggestions.push(suggestion(aiComment.suggestion, aiRange.from, aiRange.to, true));
		}
		for (const label of typo?.suggestions ?? []) {
			if (suggestions.length < 5 && !suggestions.some((s) => s.label === label)) {
				suggestions.push(suggestion(label, typo!.from, typo!.to, Boolean(aiIsSameWord)));
			}
		}

		const actions: SpellingMenuItem[] = [
			{
				label: 'Ignorieren',
				run: () => {
					closeSpellingMenu();
					if (typo) ignoreWord(ed, typo.word);
					resolveAi();
				}
			}
		];
		if (word) {
			actions.push({
				label: `„${word}“ zum Wörterbuch hinzufügen`,
				run: async () => {
					closeSpellingMenu();
					const res = await fetch('/api/spelling/dictionary', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ word })
					}).catch(() => null);
					if (!res?.ok) {
						onNotice?.('Wort konnte nicht zum Wörterbuch hinzugefügt werden');
						return;
					}
					if (!ed.isDestroyed) ignoreWord(ed, word);
					if (aiIsSameWord) resolveAi();
					onNotice?.(`„${word}“ steht jetzt im Wörterbuch`);
				}
			});
		}

		const coords = ed.view.coordsAtPos(range.from);
		const rootRect = rootEl.getBoundingClientRect();
		event.preventDefault();
		bubbleOpen = false;
		spellingMenu = {
			pos: {
				top: coords.bottom - rootRect.top + 4,
				left: clamp(coords.left - rootRect.left, 0, Math.max(0, rootRect.width - 300))
			},
			suggestions,
			actions,
			explanation: aiComment?.body ?? ''
		};
		return true;
	}

	function requestCommentFromSelection() {
		if (!editor || !onRequestComment) return;
		const { from, to, empty } = editor.state.selection;
		const quote = empty
			? ''
			: editor.state.doc.textBetween(from, to, ' ').replace(/\s+/g, ' ').trim().slice(0, 280);
		bubbleOpen = false;
		linkEditOpen = false;
		onRequestComment(quote);
	}

	function requestGlossaryFromSelection() {
		if (!editor || !onRequestGlossary) return;
		const { from, to } = editor.state.selection;
		const term = editor.state.doc.textBetween(from, to, ' ').replace(/\s+/g, ' ').trim();
		bubbleOpen = false;
		linkEditOpen = false;
		onRequestGlossary(term);
	}

	// The instruction is typed here and not in the document, so it is never shared or saved with it.
	let taskForm = $state<{
		quote: string;
		problem: string;
		typed: boolean;
		/** Where the mention was typed, also after edits by others. */
		at: () => number;
		pos: { top: number; left: number };
	} | null>(null);
	let taskDraft = $state('');
	let taskBusy = $state(false);
	let taskAnnouncement = $state('');

	function trackPosition(ed: Editor, pos: number): () => number {
		const shared = ySyncPluginKey.getState(ed.state);
		const relative = shared?.binding
			? absolutePositionToRelativePosition(pos, shared.type, shared.binding.mapping)
			: null;
		return () => {
			const now = ySyncPluginKey.getState(ed.state);
			const current =
				relative && now?.binding
					? relativePositionToAbsolutePosition(now.doc, now.type, relative, now.binding.mapping)
					: pos;
			return Math.min(current ?? ed.state.selection.to, ed.state.doc.content.size);
		};
	}

	function openTaskForm(ed: Editor, typed: boolean) {
		if (!rootEl || taskForm) return;
		const { doc, selection } = ed.state;
		const quote = selection.empty
			? sentenceBefore(doc, selection.from)
			: doc.textBetween(selection.from, selection.to, ' ').replace(/\s+/g, ' ').trim();
		const coords = ed.view.coordsAtPos(selection.to);
		const rootRect = rootEl.getBoundingClientRect();
		slashOpen = false;
		bubbleOpen = false;
		linkEditOpen = false;
		taskDraft = '';
		taskAnnouncement = '';
		taskForm = {
			quote,
			problem: passageProblem(doc, quote),
			typed,
			at: trackPosition(ed, selection.to),
			pos: {
				top: coords.bottom - rootRect.top + 6,
				left: clamp(coords.left - rootRect.left, 0, Math.max(0, rootRect.width - 320))
			}
		};
	}

	/** Closes the form; what was typed in the text goes back there as ordinary text. */
	function cancelTask() {
		if (!editor || !taskForm || taskBusy) return;
		const { typed, at } = taskForm;
		taskForm = null;
		if (typed) {
			const pos = at();
			const text = `${CLAUDE_MENTION} ${taskDraft}`;
			const tr = editor.state.tr.insertText(text, pos);
			editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + text.length)));
		}
		editor.commands.focus();
	}

	async function submitTask() {
		const instruction = taskDraft.trim();
		if (!taskForm || taskForm.problem || !instruction || taskBusy || !onCreateTask) return;
		taskBusy = true;
		try {
			if (!(await onCreateTask(taskForm.quote, instruction))) return;
			taskForm = null;
			taskAnnouncement = 'KI-Auftrag angelegt. Er wartet in den Kommentaren.';
			editor?.commands.focus();
		} finally {
			taskBusy = false;
		}
	}

	function focusField(node: HTMLElement) {
		node.focus();
	}

	function triggerSlashFromButton() {
		if (!editor) return;
		editor.chain().focus().insertContent('/').run();
	}

	function executeSlashItem(item: SlashItem) {
		if (!editor || !slashRange) return;
		const range = slashRange;
		slashOpen = false;
		slashRange = null;
		slashQuery = '';
		item.action(editor, range);
		syncActiveState(editor);
	}

	async function handleImageUpload(file: File) {
		if (!editor) return;
		const out = await onUploadImage(file);
		if (!out) return;
		const alt = out.filename.replace(/\.[^.]+$/, '');
		editor.chain().focus().setImage({ src: out.url, alt }).run();
	}

	async function openLinkEditor() {
		if (!editor) return;
		if (rootEl) {
			const { selection } = editor.state;
			const start = editor.view.coordsAtPos(selection.from);
			const end = editor.view.coordsAtPos(selection.to);
			const rootRect = rootEl.getBoundingClientRect();
			const center = (start.left + end.right) / 2 - rootRect.left;
			const top = Math.max(48, Math.min(start.top, end.top) - rootRect.top - 46);
			const halfWidth = Math.min(180, Math.max(120, rootRect.width / 2 - 12));
			const left = clamp(center, halfWidth, Math.max(halfWidth, rootRect.width - halfWidth));
			bubblePos = { top, left };
		}
		linkDraft = activeState.linkHref || 'https://';
		linkEditOpen = true;
		bubbleOpen = true;
		await tick();
		linkInputEl?.focus();
		linkInputEl?.select();
	}

	function closeLinkEditor() {
		linkEditOpen = false;
		bubbleOpen = false;
		editor?.commands.focus();
	}

	function applyLink() {
		if (!editor) return;
		const href = linkDraft.trim();
		linkEditOpen = false;
		if (!href || href === 'https://') {
			editor.chain().focus().unsetLink().run();
		} else {
			const safeHref = /^(https?:\/\/|\/|mailto:)/i.test(href) ? href : `https://${href}`;
			editor.chain().focus().extendMarkRange('link').setLink({ href: safeHref }).run();
		}
		syncActiveState(editor);
	}

	function removeLink() {
		if (!editor) return;
		linkEditOpen = false;
		editor.chain().focus().extendMarkRange('link').unsetLink().run();
		syncActiveState(editor);
	}

	function updateCodeBlockLanguage(nextLang: string) {
		if (!editor) return;
		editor.commands.updateAttributes('codeBlock', { language: nextLang.trim() || null });
		syncActiveState(editor);
	}

	function updateSelectedImageAttr(field: 'alt' | 'title', nextVal: string) {
		if (!editor || !activeState.image) return;
		editor.commands.updateAttributes('image', {
			[field]: nextVal.trim() ? nextVal : null
		});
		syncActiveState(editor);
	}

	function undoManagerOf(ed: Editor) {
		return yUndoPluginKey.getState(ed.state)?.undoManager;
	}

	export function seedMarkdown(markdown: string): boolean {
		const ed = editor;
		if (!ed) return false;
		const next = markdown || '';
		let rendered = '';
		loadWithoutUndo(undoManagerOf(ed), () => {
			ed.commands.setContent(next, { contentType: 'markdown', emitUpdate: false });
			rendered = cleanEditorMarkdown(ed.getMarkdown());
			if (next.trim().length > 0 && rendered.trim().length === 0) {
				ed.commands.setContent(next, { contentType: 'markdown' });
				rendered = cleanEditorMarkdown(ed.getMarkdown());
			}
		});
		lastEmittedMd = rendered;
		syncActiveState(ed);
		return next.trim().length === 0 || rendered.trim().length > 0;
	}

	export function applyExternalMarkdown(markdown: string) {
		if (!editor) return;
		const next = markdown || '';
		if (next === lastEmittedMd) return;
		lastEmittedMd = next;
		editor.commands.setContent(next, { contentType: 'markdown', emitUpdate: false });
		syncActiveState(editor);
	}

	export function getCurrentMarkdown(): string {
		if (!editor) return lastEmittedMd;
		return cleanEditorMarkdown(editor.getMarkdown());
	}

	export function insertImage(attrs: { src: string; alt?: string; title?: string }) {
		if (!editor) return;
		const pos = savedInsertPos;
		savedInsertPos = null;
		const chain = editor.chain().focus();
		if (pos !== null && pos >= 0 && pos <= editor.state.doc.content.size) {
			chain.setTextSelection(pos);
		}
		chain
			.setImage({
				src: attrs.src,
				alt: attrs.alt || '',
				title: attrs.title || undefined
			})
			.run();
		syncActiveState(editor);
	}

	export function replaceImageSrc(oldSrc: string, next: { src: string; alt?: string }): boolean {
		if (!editor) return false;
		let replaced = false;
		const { tr } = editor.state;
		editor.state.doc.descendants((node, pos) => {
			if (node.type.name === 'image' && node.attrs.src === oldSrc) {
				tr.setNodeMarkup(pos, undefined, {
					...node.attrs,
					src: next.src,
					alt: node.attrs.alt || next.alt || ''
				});
				replaced = true;
			}
		});
		if (replaced) {
			editor.view.dispatch(tr);
			syncActiveState(editor);
		}
		return replaced;
	}

	export function focusCommentHighlight(commentId: string): boolean {
		if (!mountEl || !commentId) return false;
		const escaped =
			typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
				? CSS.escape(commentId)
				: commentId.replace(/[^a-zA-Z0-9_-]/g, '');
		const target = mountEl.querySelector<HTMLElement>(`[data-comment-id="${escaped}"]`);
		if (!target) return false;
		target.scrollIntoView({ behavior: 'smooth', block: 'center' });
		return true;
	}

	/** Shares the topmost visible text position, or `null` while the own caret is on screen. */
	function shareViewPosition() {
		const ed = editor;
		if (!ed || !collabProvider || !collabReady || !chromeEl || !mountEl?.offsetParent) return;
		const { type, binding } = ySyncPluginKey.getState(ed.state) ?? {};
		if (!type || !binding) return;

		const rect = ed.view.dom.getBoundingClientRect();
		const top = Math.max(chromeEl.getBoundingClientRect().bottom, rect.top);
		const caretTop = ed.view.coordsAtPos(ed.state.selection.head).top;
		const caretVisible = ed.view.hasFocus() && caretTop >= top && caretTop <= window.innerHeight;
		const visible = caretVisible ? null : ed.view.posAtCoords({ left: rect.left + 4, top: top + 8 });
		collabProvider.awareness.setLocalStateField('view', {
			pos: visible && absolutePositionToRelativePosition(visible.pos, type, binding.mapping),
			time: Date.now()
		} satisfies CollabViewState);
	}

	function scheduleViewShare() {
		if (!collabProvider || viewShareTimer !== null) return;
		viewShareTimer = setTimeout(() => {
			viewShareTimer = null;
			shareViewPosition();
		}, 250);
	}

	/** Scrolls once to where a collaborator writes or reads. The own selection stays untouched. */
	export function focusPeerPosition(clientIds: number[], color: string): boolean {
		if (!editor || !rootEl || !collabProvider) return false;
		const shared = latestPeerPosition(collabProvider.awareness.getStates(), clientIds);
		const { doc, type, binding } = ySyncPluginKey.getState(editor.state) ?? {};
		if (!shared || !doc || !type || !binding) return false;
		let coords: { top: number; bottom: number };
		try {
			const pos = relativePositionToAbsolutePosition(
				doc,
				type,
				Y.createRelativePositionFromJSON(shared),
				binding.mapping
			);
			if (pos === null) return false;
			coords = editor.view.coordsAtPos(Math.min(pos, editor.state.doc.content.size));
		} catch {
			// The position comes unchecked from another client.
			return false;
		}
		clearTimeout(peerFlashTimer);
		peerFlash = {
			top: coords.top - rootEl.getBoundingClientRect().top,
			height: coords.bottom - coords.top,
			color
		};
		peerFlashTimer = setTimeout(() => (peerFlash = null), 2000);
		return true;
	}

	function scrollToCenter(node: HTMLElement) {
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		node.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth', block: 'center' });
	}

	export function replaceCommentQuote(
		quote: string,
		suggestion: string,
		exactlyOnce: boolean,
		linkUrl: string | null
	): boolean {
		if (!editor) return false;
		const replaced = replaceQuoteInEditor(editor, quote, suggestion, exactlyOnce, linkUrl);
		if (replaced) {
			syncActiveState(editor);
		}
		return replaced;
	}

	function syncDrawingSnapshotMarkers() {
		if (!mountEl) return;
		for (const img of mountEl.querySelectorAll('img')) {
			const src = img.getAttribute('src') || '';
			if (src && drawingUploads[src]) {
				img.setAttribute('data-drawing-snapshot', 'true');
			} else {
				img.removeAttribute('data-drawing-snapshot');
			}
		}
	}

	$effect(() => {
		void value;
		void drawingUploads;
		void editor;
		queueMicrotask(syncDrawingSnapshotMarkers);
	});

	onMount(() => {
		if (!mountEl) return;

		lastEmittedMd = value || '';
		loadedDocKey = docKey;

		const useCollab = Boolean(collabDoc && collabProvider && collabUser);
		const extensions = [
			StarterKit.configure({
				undoRedo: useCollab ? false : undefined,
				heading: { levels: [2, 3, 4] },
				codeBlock: { enableTabIndentation: true, tabSize: 2 },
				link: {
					openOnClick: false,
					autolink: true,
					HTMLAttributes: {
						rel: 'noopener noreferrer'
					}
				}
			}),
			Markdown.configure({
				markedOptions: { gfm: true }
			}),
			Placeholder.configure({
				placeholder:
					'Schreibe los oder tippe „/“ für Blöcke (Überschrift, Code, Tabelle, Drawing) …'
			}),
			Image.configure({
				allowBase64: false
			}),
			TableKit.configure({
				table: { resizable: false }
			}),
			TaskList,
			TaskItem.configure({ nested: true }),
			CommentHighlights,
			Spelling.configure({ check: spellingEnabled ? checkSpelling : null }),
			...(useCollab && collabDoc && collabProvider && collabUser
				? [
						Collaboration.configure({
							document: collabDoc,
							field: 'default'
						}),
						CollaborationCaret.configure({
							provider: collabProvider,
							user: collabUser
						})
					]
				: [])
		];

		const ed: Editor = new Editor({
			element: mountEl,
			editable: useCollab ? collabReady : true,
			extensions,
			...(useCollab ? {} : { content: value || '', contentType: 'markdown' as const }),
			editorProps: {
				attributes: {
					class: 'notion-prose prose',
					'aria-label': 'Artikelinhalt'
				},
				handleKeyDown: (view, event) => {
					if ((event.ctrlKey || event.metaKey) && event.altKey && event.key.toLowerCase() === 'm') {
						if (onRequestComment) {
							event.preventDefault();
							requestCommentFromSelection();
							return true;
						}
					}
					if (
						onCreateTask &&
						(event.ctrlKey || event.metaKey) &&
						event.altKey &&
						event.key.toLowerCase() === 'j'
					) {
						event.preventDefault();
						openTaskForm(ed, false);
						return true;
					}
					if (
						onRequestGlossary &&
						(event.ctrlKey || event.metaKey) &&
						event.altKey &&
						event.key.toLowerCase() === 'g'
					) {
						event.preventDefault();
						requestGlossaryFromSelection();
						return true;
					}
					if (!slashOpen) return false;
					const items = filteredSlashItems;
					if (event.key === 'ArrowDown') {
						event.preventDefault();
						if (items.length > 0) slashIndex = (slashIndex + 1) % items.length;
						return true;
					}
					if (event.key === 'ArrowUp') {
						event.preventDefault();
						if (items.length > 0) slashIndex = (slashIndex - 1 + items.length) % items.length;
						return true;
					}
					if (event.key === 'Enter' || event.key === 'Tab') {
						if (items.length > 0) {
							event.preventDefault();
							event.stopPropagation();
							executeSlashItem(items[slashIndex] ?? items[0]);
							return true;
						}
						slashOpen = false;
						return false;
					}
					if (event.key === 'Escape') {
						event.preventDefault();
						slashOpen = false;
						slashRange = null;
						return true;
					}
					return false;
				},
				// Only called for typing, never for pasted, loaded or shared text.
				handleTextInput: (view, from, to, text) => {
					const start =
						onCreateTask && !taskForm && from === to ? completedMention(view.state, from, text) : null;
					if (start === null) return false;
					view.dispatch(view.state.tr.delete(start, from));
					openTaskForm(ed, true);
					return true;
				},
				handleDOMEvents: {
					contextmenu: (_view, event): boolean => openSpellingMenu(ed, event)
				},
				handleClick: (view, _pos, event) => {
					if (!onSelectComment || !view.state.selection.empty) return false;
					const target = event.target instanceof HTMLElement ? event.target : null;
					const markEl = target?.closest<HTMLElement>('[data-comment-id]');
					const id = markEl?.dataset.commentId;
					if (id) {
						onSelectComment(id);
						return false;
					}
					return false;
				},
				handleDrop: (_view, event) => {
					const file = event.dataTransfer?.files?.[0];
					if (file && file.type.startsWith('image/')) {
						event.preventDefault();
						void handleImageUpload(file);
						return true;
					}
					return false;
				},
				handlePaste: (_view, event) => {
					const items = event.clipboardData?.items;
					if (!items) return false;
					for (const item of items) {
						if (item.type.startsWith('image/')) {
							const file = item.getAsFile();
							if (file) {
								event.preventDefault();
								void handleImageUpload(file);
								return true;
							}
						}
					}
					return false;
				}
			},
			onUpdate: ({ editor: current, transaction }) => {
				const md = cleanEditorMarkdown(current.getMarkdown());
				const isRemote = Boolean(collabDoc && isChangeOrigin(transaction));
				if (md !== lastEmittedMd) {
					lastEmittedMd = md;
					onchange(md, { isRemote });
				}
				syncActiveState(current);
				updateSlashMenu(current);
				updateBubbleMenu(current);
			},
			onSelectionUpdate: ({ editor: current }) => {
				syncActiveState(current);
				updateSlashMenu(current);
				updateBubbleMenu(current);
				scheduleViewShare();
			},
			onFocus: scheduleViewShare,
			onBlur: () => {
				scheduleViewShare();
				setTimeout(() => {
					if (!linkEditOpen) bubbleOpen = false;
				}, 160);
			}
		});

		editor = ed;
		syncActiveState(ed);
		const undoManager = undoManagerOf(ed);
		if (undoManager) {
			stopUndoWatch = watchUndoState(undoManager, ({ canUndo, canRedo }) =>
				untrack(() => {
					activeState.canUndo = canUndo;
					activeState.canRedo = canRedo;
				})
			);
		}
		onEditorReady?.();
	});

	$effect(() => {
		const ed = editor;
		if (!ed) return;
		const items = comments.map((c) => ({
			id: c.id,
			quote: c.quote,
			resolved: c.resolved,
			kind: c.kind
		}));
		updateCommentHighlights(ed, items, activeCommentId, pendingCommentQuote);
	});

	$effect(() => {
		const ed = editor;
		const ready = collabReady;
		if (!ed || !collabDoc) return;
		if (ed.isEditable !== ready) {
			ed.setEditable(ready, false);
		}
		if (ready) {
			let md = cleanEditorMarkdown(ed.getMarkdown());
			const fallbackValue = untrack(() => value || '');
			if (md.trim().length === 0 && fallbackValue.trim().length > 0) {
				loadWithoutUndo(undoManagerOf(ed), () =>
					ed.commands.setContent(fallbackValue, { contentType: 'markdown', emitUpdate: false })
				);
				md = cleanEditorMarkdown(ed.getMarkdown());
				lastEmittedMd = md;
			} else if (md !== lastEmittedMd) {
				lastEmittedMd = md;
				onchange(md, { isRemote: true });
			}
			syncActiveState(ed);
			scheduleViewShare();
		}
	});

	$effect(() => {
		const ed = editor;
		const nextKey = docKey;
		const nextVal = value || '';
		if (!ed || collabDoc) return;

		if (nextKey !== loadedDocKey || nextVal !== lastEmittedMd) {
			if (nextKey !== loadedDocKey) taskForm = null;
			loadedDocKey = nextKey;
			lastEmittedMd = nextVal;
			ed.commands.setContent(nextVal, { contentType: 'markdown', emitUpdate: false });
			syncActiveState(ed);
			slashOpen = false;
			bubbleOpen = false;
		}
	});

	onDestroy(() => {
		if (viewShareTimer !== null) clearTimeout(viewShareTimer);
		clearTimeout(peerFlashTimer);
		stopUndoWatch?.();
		editor?.destroy();
		editor = null;
	});
</script>

<svelte:window onscrollcapture={scheduleViewShare} onfocus={scheduleViewShare} />

<div class="notion-shell" bind:this={rootEl}>
	<div class="editor-sticky-chrome" bind:this={chromeEl}>
		<div class="ribbon" role="toolbar" aria-label="Formatierung">
		<div class="ribbon-group">
			<button
				type="button"
				class="rb-btn rb-btn--heading"
				class:rb-btn--active={activeState.h2}
				aria-pressed={activeState.h2}
				aria-label="Überschrift 2"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
				title="Überschrift 2"
			>
				H2
			</button>
			<button
				type="button"
				class="rb-btn rb-btn--heading"
				class:rb-btn--active={activeState.h3}
				aria-pressed={activeState.h3}
				aria-label="Überschrift 3"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
				title="Überschrift 3"
			>
				H3
			</button>
			<button
				type="button"
				class="rb-btn rb-btn--heading"
				class:rb-btn--active={activeState.h4}
				aria-pressed={activeState.h4}
				aria-label="Überschrift 4"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleHeading({ level: 4 }).run()}
				title="Überschrift 4"
			>
				H4
			</button>
		</div>

		<span class="rb-sep" aria-hidden="true"></span>

		<div class="ribbon-group">
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.bold}
				aria-pressed={activeState.bold}
				aria-label="Fett"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleBold().run()}
				title="Fett (Strg+B)"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M4.5 3h4a2.5 2.5 0 0 1 0 5h-4V3Zm0 5h4.75a2.5 2.5 0 0 1 0 5H4.5V8Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.italic}
				aria-pressed={activeState.italic}
				aria-label="Kursiv"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleItalic().run()}
				title="Kursiv (Strg+I)"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M6.5 3h5M4.5 13h5M9.5 3l-3 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.strike}
				aria-pressed={activeState.strike}
				aria-label="Durchgestrichen"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleStrike().run()}
				title="Durchgestrichen"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M2.5 8h11M10.8 5.2C10.5 3.9 9.4 3.2 7.8 3.2c-1.5 0-2.6.8-2.6 2 0 .7.3 1.2.9 1.6M5.2 10.7c.3 1.3 1.4 2.1 3 2.1 1.7 0 2.8-.8 2.8-2.1 0-.7-.3-1.2-.8-1.6" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.code}
				aria-pressed={activeState.code}
				aria-label="Inline-Code"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleCode().run()}
				title="Inline-Code"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.link}
				aria-pressed={activeState.link}
				aria-label="Link setzen"
				onmousedown={(e) => {
					e.preventDefault();
					void openLinkEditor();
				}}
				title="Link setzen"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M6.8 9.2a3 3 0 0 0 4.2.2l1.8-1.8a3 3 0 0 0-4.2-4.2L7.5 4.5M9.2 6.8a3 3 0 0 0-4.2-.2L3.2 8.4a3 3 0 0 0 4.2 4.2l1.1-1.1" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" />
				</svg>
			</button>
		</div>

		<span class="rb-sep" aria-hidden="true"></span>

		<div class="ribbon-group">
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.bulletList}
				aria-pressed={activeState.bulletList}
				aria-label="Aufzählung"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleBulletList().run()}
				title="Aufzählung"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<circle cx="3" cy="4.2" r="1" fill="currentColor" />
					<circle cx="3" cy="8" r="1" fill="currentColor" />
					<circle cx="3" cy="11.8" r="1" fill="currentColor" />
					<path d="M6 4.2h7.5M6 8h7.5M6 11.8h7.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.orderedList}
				aria-pressed={activeState.orderedList}
				aria-label="Nummerierte Liste"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleOrderedList().run()}
				title="Nummerierte Liste"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M2.5 4.2h1v-2M2.5 8h1.5L2.5 10h1.5M2.5 11.8h1.5v2H2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
					<path d="M6.5 4.2h7M6.5 8h7M6.5 11.8h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.taskList}
				aria-pressed={activeState.taskList}
				aria-label="Checkliste"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleTaskList().run()}
				title="Checkliste"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<rect x="2" y="2.5" width="4.5" height="4.5" rx="1" stroke="currentColor" stroke-width="1.35" />
					<path d="M3.2 4.7l.8.8 1.5-1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" />
					<rect x="2" y="9" width="4.5" height="4.5" rx="1" stroke="currentColor" stroke-width="1.35" />
					<path d="M8.8 4.8h5M8.8 11.2h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.blockquote}
				aria-pressed={activeState.blockquote}
				aria-label="Zitat"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleBlockquote().run()}
				title="Zitat / Hinweis"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M3 3.5v9M6.5 5h7M6.5 8h7M6.5 11h4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.codeBlock}
				aria-pressed={activeState.codeBlock}
				aria-label="Codeblock"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().toggleCodeBlock({ language: 'bash' }).run()}
				title="Codeblock"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<rect x="2" y="2.5" width="12" height="11" rx="1.8" stroke="currentColor" stroke-width="1.35" />
					<path d="M5.5 6.2L4 8l1.5 1.8M10.5 6.2L12 8l-1.5 1.8M8.6 5.8L7.4 10.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				class:rb-btn--active={activeState.table}
				aria-pressed={activeState.table}
				aria-label="Tabelle einfügen"
				disabled={activeState.table}
				onmousedown={(e) => e.preventDefault()}
				onclick={() =>
					editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
				title="Tabelle einfügen"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.35" />
					<path d="M2 6.2h12M2 9.8h12M6.2 2.5v11M10.2 2.5v11" stroke="currentColor" stroke-width="1.25" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				aria-label="Trennlinie"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().setHorizontalRule().run()}
				title="Trennlinie"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M2.5 8h11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
				</svg>
			</button>
		</div>

		<span class="rb-sep" aria-hidden="true"></span>

		<div class="ribbon-group">
			<button
				type="button"
				class="rb-btn"
				aria-label="Bild hochladen"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => fileInputEl?.click()}
				disabled={uploading}
				title="Bild hochladen"
			>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<rect x="2" y="2.8" width="12" height="10.4" rx="1.6" stroke="currentColor" stroke-width="1.35" />
					<circle cx="5.6" cy="6.2" r="1.1" fill="currentColor" />
					<path d="M2.8 11.4l3.2-3.2 2.5 2.5 1.8-1.8 2.9 2.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			{#if drawEnabled}
				<button
					type="button"
					class="rb-btn rb-btn--draw"
					onmousedown={(e) => e.preventDefault()}
					onclick={() => {
						savedInsertPos = editor?.state.selection.from ?? null;
						onOpenDrawPicker?.();
					}}
					title="Drawing aus Draw einfügen oder neu erstellen"
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M11.5 2.5l2 2-7.5 7.5-3 .75.75-3L11.5 2.5Z" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round" />
					</svg>
					<span>Draw</span>
				</button>
			{/if}
		</div>

		<div class="ribbon-right">
			{#if uploading}
				<span class="rb-upload-state" role="status" aria-live="polite">Lädt Bild …</span>
			{/if}
			<button
				type="button"
				class="rb-slash-btn"
				onmousedown={(e) => e.preventDefault()}
				onclick={triggerSlashFromButton}
				title="Block-Menü öffnen (oder „/“ tippen)"
				aria-label="Block einfügen"
			>
				<span>Block</span>
				<kbd class="kbd">/</kbd>
			</button>
			<button
				type="button"
				class="rb-btn"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().undo().run()}
				disabled={!activeState.canUndo}
				title="Rückgängig (Strg+Z)"
				aria-label="Rückgängig"
			>
				<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M5.5 4.5L2.5 7.5l3 3M3 7.5h7a3.25 3.25 0 1 1 0 6.5H7.5" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			<button
				type="button"
				class="rb-btn"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => editor?.chain().focus().redo().run()}
				disabled={!activeState.canRedo}
				title="Wiederherstellen (Strg+Y)"
				aria-label="Wiederherstellen"
			>
				<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M10.5 4.5l3 3-3 3M13 7.5H6a3.25 3.25 0 1 0 0 6.5h2.5" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
		</div>
	</div>

	{#if activeState.codeBlock}
		<div class="context-bar" role="region" aria-label="Codeblock-Einstellungen">
			<label class="context-field">
				<span>Sprache / Datei</span>
				<input
					type="text"
					class="context-input context-input--mono"
					value={activeState.codeLang}
					oninput={(e) => updateCodeBlockLanguage(e.currentTarget.value)}
					placeholder="z. B. bash oder nginx:/etc/nginx.conf"
				/>
			</label>
			<div class="context-presets">
				{#each CODE_LANG_PRESETS as lang}
					<button
						type="button"
						class="ctx-chip ctx-chip--mono"
						class:ctx-chip--active={activeState.codeLang === lang}
						onclick={() => updateCodeBlockLanguage(lang)}
					>
						{lang}
					</button>
				{/each}
			</div>
		</div>
	{:else if activeState.table}
		<div class="context-bar" role="region" aria-label="Tabellen-Werkzeuge">
			<span class="context-label">Tabelle</span>
			<button
				type="button"
				class="ctx-chip"
				onclick={() => editor?.chain().focus().addRowAfter().run()}
			>
				+ Zeile
			</button>
			<button
				type="button"
				class="ctx-chip"
				onclick={() => editor?.chain().focus().addColumnAfter().run()}
			>
				+ Spalte
			</button>
			<button
				type="button"
				class="ctx-chip"
				onclick={() => editor?.chain().focus().deleteRow().run()}
			>
				Zeile entfernen
			</button>
			<button
				type="button"
				class="ctx-chip"
				onclick={() => editor?.chain().focus().deleteColumn().run()}
			>
				Spalte entfernen
			</button>
			<button
				type="button"
				class="ctx-chip ctx-chip--danger ctx-chip--push"
				onclick={() => editor?.chain().focus().deleteTable().run()}
			>
				Tabelle löschen
			</button>
		</div>
	{:else if activeState.image}
		<div class="context-bar context-bar--image" role="region" aria-label="Bild- und Drawing-Werkzeuge">
			{#if selectedDrawingMeta?.draw_drawing_id}
				<div class="draw-ctx-row">
					<div class="draw-ctx-meta">
						<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path d="M11.5 2.5l2 2-7.5 7.5-3 .75.75-3L11.5 2.5Z" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round" />
						</svg>
						<span class="draw-ctx-name">{selectedDrawingMeta.draw_drawing_name || 'Drawing'}</span>
						<span class="draw-ctx-space">
							{selectedDrawingMeta.draw_space === 'team' ? 'Team' : 'Private'}
						</span>
						{#if selectedDrawingMeta.draw_crop}
							<span class="draw-ctx-crop">Ausschnitt</span>
						{/if}
					</div>
					<div class="draw-ctx-actions">
						{#if drawEnabled}
							<button
								type="button"
								class="ctx-chip ctx-chip--active"
								disabled={refreshingUrl === activeState.imageSrc}
								onclick={() => selectedDrawingMeta && onEditDrawing?.(selectedDrawingMeta)}
							>
								In Draw bearbeiten
							</button>
							<button
								type="button"
								class="ctx-chip"
								disabled={refreshingUrl === activeState.imageSrc}
								onclick={() => selectedDrawingMeta && onCropDrawing?.(selectedDrawingMeta)}
							>
								{selectedDrawingMeta.draw_crop ? 'Ausschnitt anpassen' : 'Zuschneiden'}
							</button>
							<button
								type="button"
								class="ctx-chip"
								disabled={refreshingUrl === activeState.imageSrc}
								onclick={() => selectedDrawingMeta && onRefreshDrawing?.(selectedDrawingMeta)}
							>
								{refreshingUrl === activeState.imageSrc ? 'Aktualisiert …' : 'Aktualisieren'}
							</button>
						{/if}
						<button
							type="button"
							class="ctx-chip ctx-chip--danger"
							disabled={refreshingUrl === activeState.imageSrc}
							onclick={() => selectedDrawingMeta && onUnlinkDrawing?.(selectedDrawingMeta)}
						>
							Verknüpfung lösen
						</button>
					</div>
				</div>
			{/if}
			<div class="img-ctx-fields">
				<label class="context-field">
					<span>Alt-Text</span>
					<input
						type="text"
						class="context-input"
						value={activeState.imageAlt}
						oninput={(e) => updateSelectedImageAttr('alt', e.currentTarget.value)}
						placeholder="Beschreibung für Screenreader …"
					/>
				</label>
				<label class="context-field">
					<span>Bildunterschrift</span>
					<input
						type="text"
						class="context-input"
						value={activeState.imageTitle}
						oninput={(e) => updateSelectedImageAttr('title', e.currentTarget.value)}
						placeholder="Abb. 01 — … (optional)"
					/>
				</label>
			</div>
		</div>
	{/if}
	</div>

	<input
		bind:this={fileInputEl}
		type="file"
		accept="image/png,image/jpeg,image/webp,image/gif"
		hidden
		onchange={(e) => {
			const file = e.currentTarget.files?.[0];
			if (file) void handleImageUpload(file);
			e.currentTarget.value = '';
		}}
	/>

	<div class="editor-mount" bind:this={mountEl}></div>

	{#if peerFlash}
		{#key peerFlash}
			<div
				class="peer-flash"
				style:top="{peerFlash.top}px"
				style:height="{peerFlash.height}px"
				style:background-color={peerFlash.color}
				aria-hidden="true"
				{@attach scrollToCenter}
			></div>
		{/key}
	{/if}

	{#if bubbleOpen || linkEditOpen}
		<div
			class="bubble-bar"
			style="top: {bubblePos.top}px; left: {bubblePos.left}px;"
			role="toolbar"
			aria-label="Textauswahl formatieren"
		>
			{#if linkEditOpen}
				<form
					class="link-form"
					onsubmit={(e) => {
						e.preventDefault();
						applyLink();
					}}
				>
					<input
						bind:this={linkInputEl}
						type="url"
						class="link-input"
						bind:value={linkDraft}
						onkeydown={(e) => {
							if (e.key === 'Escape') {
								e.preventDefault();
								closeLinkEditor();
							}
						}}
						placeholder="https://nyxta.dev/…"
						aria-label="Link-Adresse"
					/>
					<button type="submit" class="bb-btn bb-btn--primary">OK</button>
					{#if activeState.link}
						<button type="button" class="bb-btn" onclick={removeLink}>Lösen</button>
					{/if}
					<button type="button" class="bb-btn" aria-label="Schließen" onclick={closeLinkEditor}>
						<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
						</svg>
					</button>
				</form>
			{:else}
				<button
					type="button"
					class="bb-btn"
					class:bb-btn--active={activeState.bold}
					aria-pressed={activeState.bold}
					aria-label="Fett"
					onmousedown={(e) => {
						e.preventDefault();
						editor?.chain().focus().toggleBold().run();
					}}
					title="Fett"
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M4.5 3h4a2.5 2.5 0 0 1 0 5h-4V3Zm0 5h4.75a2.5 2.5 0 0 1 0 5H4.5V8Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
					</svg>
				</button>
				<button
					type="button"
					class="bb-btn"
					class:bb-btn--active={activeState.italic}
					aria-pressed={activeState.italic}
					aria-label="Kursiv"
					onmousedown={(e) => {
						e.preventDefault();
						editor?.chain().focus().toggleItalic().run();
					}}
					title="Kursiv"
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M6.5 3h5M4.5 13h5M9.5 3l-3 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
					</svg>
				</button>
				<button
					type="button"
					class="bb-btn"
					class:bb-btn--active={activeState.strike}
					aria-pressed={activeState.strike}
					aria-label="Durchgestrichen"
					onmousedown={(e) => {
						e.preventDefault();
						editor?.chain().focus().toggleStrike().run();
					}}
					title="Durchgestrichen"
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M2.5 8h11M10.8 5.2C10.5 3.9 9.4 3.2 7.8 3.2c-1.5 0-2.6.8-2.6 2 0 .7.3 1.2.9 1.6M5.2 10.7c.3 1.3 1.4 2.1 3 2.1 1.7 0 2.8-.8 2.8-2.1 0-.7-.3-1.2-.8-1.6" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" />
					</svg>
				</button>
				<button
					type="button"
					class="bb-btn"
					class:bb-btn--active={activeState.code}
					aria-pressed={activeState.code}
					aria-label="Inline-Code"
					onmousedown={(e) => {
						e.preventDefault();
						editor?.chain().focus().toggleCode().run();
					}}
					title="Inline-Code"
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
					</svg>
				</button>
				<span class="bb-sep" aria-hidden="true"></span>
				<button
					type="button"
					class="bb-btn"
					class:bb-btn--active={activeState.link}
					aria-pressed={activeState.link}
					aria-label="Link setzen"
					onmousedown={(e) => {
						e.preventDefault();
						void openLinkEditor();
					}}
					title="Link setzen"
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M6.8 9.2a3 3 0 0 0 4.2.2l1.8-1.8a3 3 0 0 0-4.2-4.2L7.5 4.5M9.2 6.8a3 3 0 0 0-4.2-.2L3.2 8.4a3 3 0 0 0 4.2 4.2l1.1-1.1" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" />
					</svg>
				</button>
				<button
					type="button"
					class="bb-btn bb-btn--text"
					class:bb-btn--active={activeState.h2}
					aria-pressed={activeState.h2}
					aria-label="Überschrift 2"
					onmousedown={(e) => {
						e.preventDefault();
						editor?.chain().focus().toggleHeading({ level: 2 }).run();
					}}
					title="Überschrift 2"
				>
					H2
				</button>
				<button
					type="button"
					class="bb-btn bb-btn--text"
					class:bb-btn--active={activeState.h3}
					aria-pressed={activeState.h3}
					aria-label="Überschrift 3"
					onmousedown={(e) => {
						e.preventDefault();
						editor?.chain().focus().toggleHeading({ level: 3 }).run();
					}}
					title="Überschrift 3"
				>
					H3
				</button>
				{#if onRequestComment}
					<span class="bb-sep" aria-hidden="true"></span>
					<button
						type="button"
						class="bb-btn bb-btn--comment"
						aria-label="Auswahl kommentieren"
						onmousedown={(e) => {
							e.preventDefault();
							requestCommentFromSelection();
						}}
						title="Auswahl kommentieren (Strg+Alt+M)"
					>
						<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M2.5 3.5h11a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H6.5L3 14.5V12H2.5a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z"
								stroke="currentColor"
								stroke-width="1.35"
								stroke-linejoin="round"
							/>
						</svg>
						<span>Kommentar</span>
					</button>
				{/if}
				{#if onCreateTask}
					<button
						type="button"
						class="bb-btn bb-btn--comment"
						aria-label="KI-Auftrag für die Auswahl anlegen"
						onmousedown={(e) => {
							e.preventDefault();
							if (editor) openTaskForm(editor, false);
						}}
						title="KI-Auftrag für die Auswahl anlegen (Strg+Alt+J)"
					>
						<span>KI-Auftrag</span>
					</button>
				{/if}
				{#if onRequestGlossary}
					<button
						type="button"
						class="bb-btn bb-btn--comment"
						aria-label="Auswahl ins Glossar aufnehmen"
						onmousedown={(e) => {
							e.preventDefault();
							requestGlossaryFromSelection();
						}}
						title="Auswahl ins Glossar aufnehmen (Strg+Alt+G)"
					>
						<span>Ins Glossar</span>
					</button>
				{/if}
			{/if}
		</div>
	{/if}

	{#if spellingMenu}
		{#key spellingMenu}
			<SpellingMenu {...spellingMenu} onClose={closeSpellingMenu} />
		{/key}
	{/if}

	<p class="sr-only" role="status">{taskAnnouncement}</p>
	{#if taskForm}
		<form
			class="task-form"
			style="top: {taskForm.pos.top}px; left: {taskForm.pos.left}px;"
			onsubmit={(e) => {
				e.preventDefault();
				void submitTask();
			}}
		>
			<label for="task-instruction" class="task-label">
				{taskForm.quote ? 'KI-Auftrag für' : 'KI-Auftrag'}
				{#if taskForm.quote}<span class="task-quote">„{taskForm.quote}“</span>{/if}
			</label>
			{#if taskForm.problem}
				<p class="task-problem" role="alert">{taskForm.problem}</p>
			{/if}
			<input
				id="task-instruction"
				type="text"
				class="task-input"
				maxlength="1900"
				placeholder="z. B. kürzer formulieren, Link suchen"
				autocomplete="off"
				use:focusField
				bind:value={taskDraft}
				onkeydown={(e) => {
					if (e.key !== 'Escape') return;
					e.preventDefault();
					e.stopPropagation();
					cancelTask();
				}}
			/>
			<div class="task-foot">
				<button type="button" class="task-btn" disabled={taskBusy} onclick={cancelTask}>
					{taskForm.typed ? 'Als Text behalten (Esc)' : 'Abbrechen (Esc)'}
				</button>
				<button
					type="submit"
					class="task-btn task-btn--primary"
					disabled={taskBusy || Boolean(taskForm.problem) || !taskDraft.trim()}
				>
					Anlegen
				</button>
			</div>
		</form>
	{/if}

	{#if slashOpen}
		<div
			class="slash-menu"
			style="top: {slashPos.top}px; left: {slashPos.left}px;"
			role="listbox"
			aria-label="Block einfügen"
		>
			<div class="slash-head">
				<span>Block einfügen</span>
				{#if slashQuery}
					<span class="slash-q">/{slashQuery}</span>
				{/if}
			</div>
			{#if filteredSlashItems.length === 0}
				<div class="slash-empty">Kein passender Block gefunden</div>
			{:else}
				<ul class="slash-list">
					{#each filteredSlashItems as item, idx (item.id)}
						<li>
							<button
								type="button"
								role="option"
								aria-selected={idx === slashIndex}
								class="slash-item"
								class:slash-item--active={idx === slashIndex}
								onmouseenter={() => (slashIndex = idx)}
								onmousedown={(e) => {
									e.preventDefault();
									executeSlashItem(item);
								}}
							>
								<span class="slash-icon">
									{#if item.id === 'h2'}
										<span class="slash-h">H2</span>
									{:else if item.id === 'h3'}
										<span class="slash-h">H3</span>
									{:else if item.id === 'h4'}
										<span class="slash-h">H4</span>
									{:else if item.id === 'bullet'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<circle cx="3" cy="4.2" r="1" fill="currentColor" />
											<circle cx="3" cy="8" r="1" fill="currentColor" />
											<circle cx="3" cy="11.8" r="1" fill="currentColor" />
											<path d="M6 4.2h7.5M6 8h7.5M6 11.8h7.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
										</svg>
									{:else if item.id === 'ordered'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<path d="M2.5 4.2h1v-2M2.5 8h1.5L2.5 10h1.5M2.5 11.8h1.5v2H2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
											<path d="M6.5 4.2h7M6.5 8h7M6.5 11.8h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
										</svg>
									{:else if item.id === 'todo'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<rect x="2" y="2.5" width="4.5" height="4.5" rx="1" stroke="currentColor" stroke-width="1.35" />
											<path d="M3.2 4.7l.8.8 1.5-1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" />
											<rect x="2" y="9" width="4.5" height="4.5" rx="1" stroke="currentColor" stroke-width="1.35" />
											<path d="M8.8 4.8h5M8.8 11.2h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
										</svg>
									{:else if item.id === 'code'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
										</svg>
									{:else if item.id === 'agent'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.35" />
											<path d="M5 6.5L7.5 8.5L5 10.5M8.5 10.5h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
										</svg>
									{:else if item.id === 'embed-use-case' || item.id === 'embed-regel'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.35" />
											<path d="M4.5 6h7M4.5 9h5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
										</svg>
									{:else if item.id === 'quote'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<path d="M3 3.5v9M6.5 5h7M6.5 8h7M6.5 11h4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
										</svg>
									{:else if item.id === 'table'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.35" />
											<path d="M2 6.2h12M2 9.8h12M6.2 2.5v11M10.2 2.5v11" stroke="currentColor" stroke-width="1.25" />
										</svg>
									{:else if item.id === 'divider'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<path d="M2.5 8h11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
										</svg>
									{:else if item.id === 'image'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<rect x="2" y="2.8" width="12" height="10.4" rx="1.6" stroke="currentColor" stroke-width="1.35" />
											<circle cx="5.6" cy="6.2" r="1.1" fill="currentColor" />
											<path d="M2.8 11.4l3.2-3.2 2.5 2.5 1.8-1.8 2.9 2.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
										</svg>
									{:else if item.id === 'drawing'}
										<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<path d="M11.5 2.5l2 2-7.5 7.5-3 .75.75-3L11.5 2.5Z" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round" />
										</svg>
									{/if}
								</span>
								<span class="slash-copy">
									<span class="slash-label">{item.label}</span>
									<span class="slash-desc">{item.description}</span>
								</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
</div>

<style>
	.notion-shell {
		position: relative;
		display: flex;
		flex-direction: column;
		min-height: 520px;
	}

	.editor-sticky-chrome {
		position: sticky;
		top: 0;
		z-index: 12;
		background-color: var(--bg-page);
		margin-bottom: 20px;
	}

	.ribbon {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px;
		padding: 8px 0;
		background-color: var(--bg-page);
		border-top: 1px solid var(--line-hairline);
		border-bottom: 1px solid var(--line-hairline);
	}

	.ribbon-group {
		display: inline-flex;
		align-items: center;
		gap: 1px;
	}

	.ribbon-right {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.rb-upload-state {
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
		padding: 0 8px;
		white-space: nowrap;
	}

	.rb-sep {
		width: 1px;
		height: 16px;
		margin: 0 2px;
		background-color: var(--line-hairline);
		flex: none;
	}

	.rb-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-width: 28px;
		height: 32px;
		padding: 0 4px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		font-size: 12px;
		font-weight: 500;
		white-space: nowrap;
		color: var(--ink-secondary);
		cursor: pointer;
		transition:
			background-color 120ms var(--ease),
			color 120ms var(--ease),
			border-color 120ms var(--ease),
			transform 100ms var(--ease);
	}

	.rb-btn:active:not(:disabled) {
		transform: scale(0.97);
	}

	.rb-btn--heading {
		font-weight: 600;
		letter-spacing: -0.02em;
	}

	.rb-btn:hover:not(:disabled) {
		background-color: var(--bg-subtle);
		color: var(--ink-primary);
	}

	.rb-btn:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.rb-btn--active {
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.rb-btn--draw {
		color: var(--accent);
	}

	.rb-btn--draw:hover:not(:disabled) {
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.rb-slash-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 32px;
		padding: 0 6px;
		margin-right: 2px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
		transition:
			border-color 120ms var(--ease),
			background-color 120ms var(--ease),
			color 120ms var(--ease),
			transform 100ms var(--ease);
	}

	.rb-slash-btn:hover {
		border-color: var(--line-control);
		background-color: var(--bg-subtle);
		color: var(--ink-primary);
	}

	.rb-slash-btn:active {
		transform: scale(0.97);
	}

	/* Contextual Block Bar */
	.context-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		margin-top: 8px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-subtle);
	}

	.context-bar--image {
		flex-direction: column;
		align-items: stretch;
		gap: 10px;
	}

	.context-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-primary);
		margin-right: 4px;
	}

	.context-field {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.context-input {
		width: 240px;
		max-width: 100%;
		height: 30px;
		padding: 0 9px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12.5px;
		color: var(--ink-primary);
	}

	.context-input--mono {
		font-family: var(--font-mono);
		font-size: 12px;
	}

	.context-presets {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.ctx-chip {
		height: 28px;
		padding: 0 9px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
		transition:
			border-color 120ms var(--ease),
			color 120ms var(--ease),
			background-color 120ms var(--ease);
	}

	.ctx-chip--mono {
		font-family: var(--font-mono);
		font-size: 11.5px;
	}

	.ctx-chip:hover:not(:disabled) {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.ctx-chip:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.ctx-chip--active {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.ctx-chip--danger {
		color: var(--status-danger);
	}

	.ctx-chip--danger:hover:not(:disabled) {
		border-color: var(--status-danger);
		background-color: var(--danger-soft);
	}

	.ctx-chip--push {
		margin-left: auto;
	}

	.draw-ctx-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.draw-ctx-meta {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12.5px;
		color: var(--accent);
	}

	.draw-ctx-name {
		font-weight: 600;
		color: var(--ink-primary);
	}

	.draw-ctx-space {
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		border: 1px solid var(--line-hairline);
		font-size: 12px;
		color: var(--ink-muted);
	}

	.draw-ctx-crop {
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		background-color: var(--accent-soft);
		border: 1px solid var(--accent);
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
	}

	.draw-ctx-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.img-ctx-fields {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
	}

	.img-ctx-fields .context-field {
		flex: 1 1 220px;
	}

	.img-ctx-fields .context-input {
		flex: 1;
		width: auto;
	}

	/* Editor Surface */
	.editor-mount {
		flex: 1;
		min-height: 480px;
	}

	.editor-mount :global(.notion-prose) {
		min-height: 480px;
		padding: 2px 0 140px;
		outline: none;
		overflow-x: auto;
	}

	.editor-mount :global(.notion-prose p.is-editor-empty:first-child::before) {
		content: attr(data-placeholder);
		float: left;
		color: var(--ink-muted);
		pointer-events: none;
		height: 0;
	}

	.editor-mount :global(.notion-prose pre) {
		padding: 14px 16px;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		overflow-x: auto;
	}

	.editor-mount :global(.notion-prose pre code) {
		display: block;
		padding: 0;
		border: 0;
		background: none;
		font-family: var(--font-mono);
		font-size: 13px;
		line-height: 1.62;
	}

	.editor-mount :global(.notion-prose img) {
		display: block;
		max-width: 100%;
		height: auto;
		margin: var(--space-4) 0;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		cursor: pointer;
	}

	.editor-mount :global(.notion-prose img.ProseMirror-selectednode) {
		outline: 2px solid var(--accent);
		outline-offset: 3px;
	}

	.editor-mount :global(img[data-drawing-snapshot='true']) {
		padding: 16px;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: transparent;
	}

	:global(:root[data-theme='dark']) .editor-mount :global(img[data-drawing-snapshot='true']) {
		border-color: var(--line-hairline);
		filter: invert(93%) hue-rotate(180deg);
	}

	.editor-mount :global(.notion-prose ul[data-type='taskList']) {
		list-style: none;
		padding-left: 0;
	}

	.editor-mount :global(.notion-prose ul[data-type='taskList'] li) {
		display: flex;
		align-items: flex-start;
		gap: 10px;
	}

	.editor-mount :global(.notion-prose ul[data-type='taskList'] li > label) {
		flex: none;
		margin-top: 5px;
		user-select: none;
	}

	.editor-mount :global(.notion-prose ul[data-type='taskList'] li > label input[type='checkbox']) {
		width: 15px;
		height: 15px;
		accent-color: var(--accent);
		cursor: pointer;
	}

	.editor-mount :global(.notion-prose ul[data-type='taskList'] li > div) {
		flex: 1;
		min-width: 0;
	}

	.editor-mount :global(.notion-prose ul[data-type='taskList'] li[data-checked='true'] > div) {
		color: var(--ink-muted);
		text-decoration: line-through;
	}

	.editor-mount :global(.notion-prose table) {
		width: 100%;
		border-collapse: collapse;
		margin: var(--space-5) 0;
	}

	.editor-mount :global(.notion-prose th),
	.editor-mount :global(.notion-prose td) {
		border: 1px solid var(--line-hairline);
		padding: 8px 10px;
		min-width: 80px;
	}

	.editor-mount :global(.notion-prose th) {
		background-color: var(--bg-subtle);
		font-weight: 600;
	}

	.editor-mount :global(.notion-prose .selectedCell) {
		background-color: var(--accent-soft);
	}

	/* Floating selection bubble toolbar */
	.bubble-bar {
		position: absolute;
		z-index: 30;
		/* Further rows on narrow screens grow upwards and leave the selected text visible. */
		transform: translate(-50%, calc(36px - 100%));
		width: max-content;
		max-width: calc(100% - 16px);
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px;
		padding: 4px;
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		box-shadow: var(--shadow-popover);
	}

	.bb-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 28px;
		height: 28px;
		padding: 0 7px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.bb-btn--text {
		font-weight: 600;
	}

	.bb-btn:hover {
		background-color: var(--bg-subtle);
	}

	.bb-btn--active {
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.bb-btn--primary {
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.bb-btn--comment {
		gap: 5px;
		padding: 0 9px;
		color: var(--accent);
		font-weight: 500;
	}

	.bb-btn--comment:hover {
		background-color: var(--accent-soft);
	}

	.bb-sep {
		width: 1px;
		height: 16px;
		margin: 0 2px;
		background-color: var(--line-hairline);
	}

	.link-form {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		max-width: 100%;
	}

	.link-input {
		width: min(220px, 52vw);
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		font-family: var(--font-mono);
		font-size: 12px;
	}

	/* Slash command popover */
	.task-form {
		position: absolute;
		z-index: 35;
		width: min(320px, 100%);
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		box-shadow: var(--shadow-popover);
	}

	.task-label {
		font-size: 12px;
		font-weight: 600;
		line-height: 1.45;
		color: var(--ink-primary);
	}

	.task-quote {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		font-weight: 400;
		color: var(--ink-secondary);
	}

	.task-problem {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--status-danger);
	}

	.task-input {
		height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		font-family: var(--font-display);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.task-input:focus {
		outline: none;
		border-color: var(--accent);
		background-color: var(--bg-page);
	}

	.task-foot {
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}

	.task-btn {
		height: 28px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.task-btn--primary {
		border-color: var(--accent);
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.task-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.task-btn:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.slash-menu {
		position: absolute;
		z-index: 35;
		width: min(300px, calc(100vw - 32px));
		max-height: 340px;
		overflow-y: auto;
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		box-shadow: var(--shadow-popover);
		scrollbar-width: thin;
		scrollbar-color: var(--line-hairline) transparent;
	}

	.slash-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line-hairline);
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-muted);
	}

	.slash-q {
		font-family: var(--font-mono);
		color: var(--accent);
	}

	.slash-list {
		list-style: none;
		padding: 4px;
		margin: 0;
	}

	.slash-item {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 7px 8px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		text-align: left;
		cursor: pointer;
	}

	.slash-item--active,
	.slash-item:hover {
		background-color: var(--bg-subtle);
	}

	.slash-icon {
		flex: none;
		width: 30px;
		height: 30px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		color: var(--ink-secondary);
	}

	.slash-h {
		font-size: 11.5px;
		font-weight: 600;
		letter-spacing: -0.02em;
	}

	.slash-item--active .slash-icon {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.slash-copy {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.slash-label {
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
		line-height: 1.25;
	}

	.slash-desc {
		font-size: 12px;
		color: var(--ink-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.slash-empty {
		padding: 14px 12px;
		font-size: 12.5px;
		color: var(--ink-muted);
	}

	.rb-btn:focus-visible,
	.rb-slash-btn:focus-visible,
	.ctx-chip:focus-visible,
	.bb-btn:focus-visible,
	.slash-item:focus-visible,
	.context-input:focus-visible,
	.link-input:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.editor-mount :global(.collaboration-carets__caret) {
		position: relative;
		margin-left: -1px;
		margin-right: -1px;
		border-left: 2px solid;
		word-break: normal;
		pointer-events: none;
	}

	.editor-mount :global(.collaboration-carets__label) {
		position: absolute;
		top: -1.4em;
		left: -2px;
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		font-family: var(--font-display);
		font-size: 11px;
		font-style: normal;
		font-weight: 600;
		line-height: 1;
		color: #ffffff;
		white-space: nowrap;
		user-select: none;
		pointer-events: none;
		z-index: 5;
	}

	.peer-flash {
		position: absolute;
		left: 0;
		right: 0;
		border-radius: var(--radius-xs);
		opacity: 0.28;
		pointer-events: none;
	}

	/* Explicit ink, so extensions that darken the page adjust text and mark together. */
	.editor-mount :global(.comment-highlight) {
		color: var(--ink-primary);
		background-color: var(--comment-bg);
		border-bottom: 2px solid var(--comment-border);
		border-radius: var(--radius-xs);
		padding: 0 2px;
		cursor: pointer;
		transition:
			background-color 140ms var(--ease),
			border-color 140ms var(--ease);
	}

	.editor-mount :global(a .comment-highlight) {
		color: var(--accent);
	}

	.editor-mount :global(.comment-highlight:hover) {
		background-color: var(--comment-bg-hover);
	}

	.editor-mount :global(.comment-highlight--active) {
		background-color: var(--comment-bg-active);
		border-bottom-color: var(--status-draft);
	}

	.editor-mount :global(.comment-highlight--spellcheck) {
		background-color: var(--danger-soft);
		border-bottom: 2px dotted var(--status-danger);
	}

	.editor-mount :global(.comment-highlight--spellcheck:hover) {
		background-color: color-mix(in srgb, var(--status-danger) 14%, transparent);
	}

	.editor-mount :global(.comment-highlight--spellcheck.comment-highlight--active) {
		background-color: color-mix(in srgb, var(--status-danger) 18%, transparent);
		border-bottom: 2px solid var(--status-danger);
	}

	.editor-mount :global(.spelling-error) {
		text-decoration: underline wavy var(--status-danger) 1px;
		text-underline-offset: 3px;
		text-decoration-skip-ink: none;
	}

	.editor-mount :global(.comment-highlight--resolved) {
		background-color: var(--bg-raised);
		border-bottom-style: dashed;
		border-bottom-color: var(--ink-muted);
	}

	.editor-mount :global(.comment-highlight--pending) {
		background-color: var(--accent-soft);
		border-bottom: 2px solid var(--accent);
	}

	@media (hover: none), (pointer: coarse) {
		.rb-btn,
		.rb-slash-btn {
			min-width: 36px;
			height: 36px;
		}
		.task-input,
		.task-btn {
			height: 36px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.rb-btn:active:not(:disabled),
		.rb-slash-btn:active {
			transform: none;
		}
	}

	@media (max-width: 760px) {
		.ribbon {
			flex-wrap: nowrap;
			overflow-x: auto;
			-webkit-overflow-scrolling: touch;
			padding-bottom: 8px;
		}
		.ribbon-group,
		.ribbon-right {
			flex: none;
		}
	}
</style>
