<script lang="ts">
	import CoverImage from '#lib/components/CoverImage.svelte';
	import { onMount, tick, untrack } from 'svelte';
	import { beforeNavigate, goto, replaceState } from '$app/navigation';
	import type { Folder, Post, PostComment, TopicRecord } from '#lib/server/db';
	import type { ArticleStatsSummary, CmsArticleStatsPayload } from '#lib/analyticsTypes';
	import type { GitSyncResult, GitSyncStatus } from '#lib/server/gitSync';
	import { isSuggestable, type SiteCheckScopeChoice } from '#lib/siteCheck';
	import {
		CONTENT_TYPES,
		DEFAULT_TOPICS,
		SECTION_CONFIGS,
		contentUrlForItem,
		SECTION_SHORT_CODES,
		defaultLicenseForType,
		getEditablePostFields,
		hasUpdateDraft,
		statusLabel,
		type AiAssistLevel,
		type CmsTemplateRecord,
		type ContentMeta,
		type ContentStatus,
		type ContentType,
		type SectionSettingRecord
	} from '#lib/contentModel';
	import {
		buildFolderBreadcrumb,
		buildFolderTree,
		flattenFolderOptions
	} from '#lib/folders';
	import NyxtaLogo from '#lib/components/NyxtaLogo.svelte';
	import NotionEditor from '#lib/components/NotionEditor.svelte';
	import CmsExplorerTree from '#lib/components/CmsExplorerTree.svelte';
	import CmsDetailsInspector from '#lib/components/CmsDetailsInspector.svelte';
	import {
		asksForSearch,
		CLAUDE_MENTION,
		hasMentionInText,
		mentionTask,
		openTask
	} from '#lib/claudeMention';
	import CmsCommentsPanel from '#lib/components/CmsCommentsPanel.svelte';
	import CmsSiteCheckModal from '#lib/components/CmsSiteCheckModal.svelte';
	import CmsTokensModal from '#lib/components/CmsTokensModal.svelte';
	import CmsTopicsModal from '#lib/components/CmsTopicsModal.svelte';
	import CmsSectionsModal from '#lib/components/CmsSectionsModal.svelte';
	import CmsTemplatesModal from '#lib/components/CmsTemplatesModal.svelte';
	import CmsNewPostModal from '#lib/components/CmsNewPostModal.svelte';
	import CmsGlossaryModal from '#lib/components/CmsGlossaryModal.svelte';
	import CmsGlossaryFinderModal from '#lib/components/CmsGlossaryFinderModal.svelte';
	import CmsQuickSwitcher, { type QuickAction } from '#lib/components/CmsQuickSwitcher.svelte';
	import DrawPickerModal from '#lib/components/DrawPickerModal.svelte';
	import DrawCropModal from '#lib/components/DrawCropModal.svelte';
	import DrawEmbedModal from '#lib/components/DrawEmbedModal.svelte';
	import type {
		DrawCropRect,
		DrawDrawingItem,
		DrawSnapshotResponse,
		DrawSpace,
		DrawUploadMetaClient
	} from '#lib/drawTypes';
	import {
		collabColorForHandle,
		PostCollabSession,
		type CollabConnectionStatus,
		type CollabMetaFields,
		type CollabPeerInfo,
		type CollabSeedPost
	} from '#lib/collabClient';
	import { attachCodeCopy } from '#lib/copyCode';
	import type { CreatedGlossaryDraft } from '#lib/glossaryDrafts';
	import {
		excerptHints,
		isPlaceholderSlug,
		isPlaceholderTitle,
		titleHints
	} from '#lib/metadataRules';
	import type { MetadataSuggestions } from '#lib/metadataSuggestions';
	import { formatIssueNumber, isValidSlug, slugify } from '#lib/slug';
	import {
		MAX_TAGS_PER_POST,
		normalizeSingleTag,
		normalizeTags,
		SUGGESTED_TAGS,
		tagsEqual
	} from '#lib/tags';

	interface LocalDraftSnapshot {
		title: string;
		slug: string;
		excerpt: string;
		topic: string;
		tags?: string[];
		folderId: number | null;
		coverImage: string;
		coverCaption: string;
		bodyMd: string;
		savedAt: number;
	}

	function draftKey(postId: number): string {
		return `nyxta-cms-draft-${postId}`;
	}

	function readLocalDraft(postId: number): LocalDraftSnapshot | null {
		if (typeof localStorage === 'undefined') return null;
		try {
			const raw = localStorage.getItem(draftKey(postId));
			if (!raw) return null;
			return JSON.parse(raw) as LocalDraftSnapshot;
		} catch {
			return null;
		}
	}

	function clearLocalDraft(postId: number | null) {
		if (postId === null || typeof localStorage === 'undefined') return;
		try {
			localStorage.removeItem(draftKey(postId));
		} catch {}
	}

	function autofocus(node: HTMLInputElement) {
		node.focus();
	}

	function authorInitials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return 'N';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
	}

	let { data } = $props();

	const initialData = untrack(() => ({
		posts: [...data.posts],
		folders: [...data.folders],
		topics: [...(data.topics ?? [])],
		sectionSettings: [...(data.sectionSettings ?? [])],
		templates: [...(data.templates ?? [])],
		gitSync: { ...data.gitSync },
		draw: { ...data.draw },
		spellcheck: { ...data.spellcheck },
		drawingUploads: { ...data.drawingUploads },
		selectedId: data.initialSelectedId,
		previewHtml: data.initialPreviewHtml || ''
	}));

	let posts = $state<Post[]>(initialData.posts);
	let folders = $state<Folder[]>(initialData.folders);
	let configuredTopics = $state<TopicRecord[]>(initialData.topics);
	let sectionSettings = $state<SectionSettingRecord[]>(initialData.sectionSettings);
	let templates = $state<CmsTemplateRecord[]>(initialData.templates);
	let topicsModalOpen = $state(false);
	let sectionsModalOpen = $state(false);
	let tokensModalOpen = $state(false);
	let siteCheckScope = $state<SiteCheckScopeChoice | null>(null);
	let templatesModalOpen = $state(false);
	let newPostModalState = $state<{
		open: boolean;
		folderId: number | null;
		type: ContentType;
	}>({ open: false, folderId: null, type: 'beitrag' });
	/** The selected text while its glossary dialog is open. */
	let glossaryTerm = $state<string | null>(null);
	/** The text that is searched for terms while the dialog is open. */
	let glossarySearch = $state<{ postId: number; title: string; body_md: string } | null>(null);
	let glossarySearchBtn = $state<HTMLButtonElement>();
	let gitSyncStatus = $state<GitSyncStatus>(initialData.gitSync);
	const drawStatus = initialData.draw;
	const spellcheckStatus = initialData.spellcheck;
	let drawingUploads = $state<Record<string, DrawUploadMetaClient>>(initialData.drawingUploads);

	// Draw picker & embed modal state
	type DrawFlowTarget =
		| { kind: 'editor-insert' }
		| { kind: 'raw-insert' }
		| { kind: 'cover-insert' }
		| { kind: 'editor-replace'; oldUrl: string; uploadId: string }
		| { kind: 'cover-replace'; oldUrl: string; uploadId: string };

	let drawPickerTarget = $state<DrawFlowTarget | null>(null);
	let drawCropSession = $state<{
		drawingId: string;
		drawingName: string;
		drawingSpace: DrawSpace;
		initialCrop: DrawCropRect | null;
		target: DrawFlowTarget;
		fromPicker: boolean;
	} | null>(null);
	let drawEmbedSession = $state<{
		drawingId: string;
		drawingName: string;
		drawingSpace: DrawSpace;
		activeCrop: DrawCropRect | null;
		target: DrawFlowTarget;
	} | null>(null);
	let refreshingDrawUrl = $state<string | null>(null);
	let brokenDrawMeta = $state<{ meta: DrawUploadMetaClient; message: string } | null>(null);
	let notionEditorRef = $state<{
		insertImage: (attrs: { src: string; alt?: string; title?: string }) => void;
		replaceImageSrc: (oldSrc: string, next: { src: string; alt?: string }) => boolean;
		seedMarkdown: (markdown: string) => void;
		applyExternalMarkdown: (markdown: string) => void;
		getCurrentMarkdown: () => string;
		focusCommentHighlight: (commentId: string) => boolean;
		focusPeerPosition: (clientIds: number[], color: string) => boolean;
		replaceCommentQuote: (
			quote: string,
			suggestion: string,
			exactlyOnce: boolean,
			linkUrl: string | null
		) => boolean;
	} | null>(null);

	// Live collaboration (Yjs CRDT + SSE + Awareness)
	let collabSession = $state.raw<PostCollabSession | null>(null);
	let collabStatus = $state<CollabConnectionStatus>('offline');
	let collabSynced = $state(false);
	let collabFallbackReady = $state(false);
	let collabPeers = $state<CollabPeerInfo[]>([]);
	let pendingSeedPost = $state<CollabSeedPost | null>(null);
	let collabEditorReady = $state(false);
	let collabResetNonce = $state(0);
	let rawSyncTimer: ReturnType<typeof setTimeout> | null = null;

	const collabUser = $derived({
		name: data.session.author_name,
		color: collabColorForHandle(data.session.author_handle)
	});

	const otherCollabPeers = $derived.by(() => {
		const myId = collabSession?.clientId;
		const seen = new Set<string>();
		const out: CollabPeerInfo[] = [];
		for (const p of collabPeers) {
			if (p.clientId === myId) continue;
			const key = `${p.handle.toLowerCase()}:${p.name}`;
			if (seen.has(key)) continue;
			seen.add(key);
			out.push(p);
		}
		return out;
	});

	let briefNotice = $state('');
	let briefNoticeTimer: ReturnType<typeof setTimeout> | undefined;

	/** Shown for a moment even while the post is unsaved, unlike `statusNotice`. */
	function showBriefNotice(message: string) {
		clearTimeout(briefNoticeTimer);
		briefNotice = message;
		if (message) briefNoticeTimer = setTimeout(() => (briefNotice = ''), 4000);
	}

	async function jumpToPeer(peer: CollabPeerInfo) {
		if (editorMode !== 'editor') {
			switchMode('editor');
			await tick();
		}
		const clientIds = collabPeers
			.filter(
				(p) =>
					p.clientId !== collabSession?.clientId &&
					p.handle.toLowerCase() === peer.handle.toLowerCase() &&
					p.name === peer.name
			)
			.map((p) => p.clientId);
		const found = notionEditorRef?.focusPeerPosition(clientIds, peer.color) ?? false;
		showBriefNotice(found ? '' : `Position von ${peer.name} ist nicht verfügbar`);
	}

	function syncCollabMeta<K extends keyof CollabMetaFields>(key: K, value: CollabMetaFields[K]) {
		collabSession?.setMetaField(key, value);
	}

	let selectedId = $state<number | null>(initialData.selectedId);
	let selectedFolderId = $state<number | 'all' | 'unfiled'>('all');
	let filter = $state<'all' | 'draft' | 'published'>('all');
	let typeFilter = $state<ContentType | 'all'>('all');
	let postSort = $state<'updated' | 'issue' | 'title'>('title');
	let searchQuery = $state('');
	let editorMode = $state<'editor' | 'markdown' | 'preview'>('editor');
	let detailsOpen = $state(false);
	let detailsInspector = $state<ReturnType<typeof CmsDetailsInspector>>();
	let viewportWidth = $state<number>();
	let commentsOpen = $state(false);
	let quickSwitcherOpen = $state(false);
	let shortcutsOpen = $state(false);
	let publishMenuOpen = $state(false);
	let postComments = $state<PostComment[]>([]);
	let activeCommentId = $state<string | null>(null);
	let pendingCommentQuote = $state('');
	let commentSubmitting = $state(false);
	let commentComposerNonce = $state(0);
	let spellcheckRunning = $state(false);
	let applyingSuggestionId = $state<string | null>(null);
	let askingIds = $state<string[]>([]);
	let claudeErrors = $state<Record<string, string>>({});
	let tasksRunning = $state(false);
	let taskRun = $state<{ ids: string[]; current: number } | null>(null);
	/** Counted from the comments, because someone else may be working on the same tasks. */
	const tasksNote = $derived.by(() => {
		if (!taskRun) return '';
		if (tasksRunning) return `Auftrag ${taskRun.current} von ${taskRun.ids.length} läuft`;
		const open = postComments.filter((c) => taskRun?.ids.includes(c.id) && openTask(c));
		const failed = open.filter((c) => claudeErrors[c.id]).length;
		return `${taskRun.ids.length - open.length} erledigt${failed ? `, ${failed} fehlgeschlagen` : ''}`;
	});
	let sidebarCollapsed = $state(false);
	let foldersOpen = $state(true);
	let gitInfoOpen = $state(false);
	/** By post, so an answer still belongs to its post after switching to another one. */
	let metadataSuggestions = $state<Record<number, MetadataSuggestions>>({});
	let metadataNotices = $state<Record<number, string>>({});
	let suggestingMetadataIds = $state<number[]>([]);

	// Per-article Umami analytics (loaded asynchronously after mount so CMS never blocks)
	let articleStatsById = $state<Record<number, ArticleStatsSummary>>({});
	let articleStatsStatus = $state<
		'loading' | 'ready' | 'not_configured' | 'missing_credentials' | 'error'
	>('loading');
	const statsNumberFmt = new Intl.NumberFormat('de-DE');

	function formatCompactViews(count: number): string {
		if (count >= 10000) return `${Math.round(count / 1000)}k`;
		if (count >= 1000) return `${(count / 1000).toFixed(1).replace('.', ',')}k`;
		return String(count);
	}

	async function loadArticleStats(forceRefresh = false) {
		if (forceRefresh) {
			articleStatsStatus = 'loading';
		}
		try {
			const res = await fetch(
				forceRefresh ? '/api/analytics/articles?refresh=1' : '/api/analytics/articles',
				{ headers: { Accept: 'application/json' } }
			);
			if (!res.ok) {
				articleStatsStatus = 'error';
				return;
			}
			const payload = (await res.json()) as CmsArticleStatsPayload;
			articleStatsStatus = payload.status;
			if (payload.status === 'ready') {
				articleStatsById = payload.stats ?? {};
			}
		} catch {
			articleStatsStatus = 'error';
		}
	}

	onMount(() => {
		void loadArticleStats(false);
		void document.fonts.ready.then(() => {
			autosizeTextarea(titleTextareaEl);
			autosizeTextarea(excerptTextareaEl);
		});
	});

	// Folder tree UI state
	let expandedFolderIds = $state<Set<number>>(new Set(initialData.folders.map((f) => f.id)));
	let creatingRootFolder = $state(false);
	let newRootFolderName = $state('');
	let creatingParentId = $state<number | null>(null);
	let newChildFolderName = $state('');
	let editingFolderId = $state<number | null>(null);
	let renameFolderDraft = $state('');
	let pendingDeleteFolder = $state<{ id: number; name: string } | null>(null);
	let dragOverFolderId = $state<number | 'unfiled' | null>(null);

	// Working editor fields
	let title = $state('');
	let slug = $state('');
	let slugTouched = $state(false);
	let excerpt = $state('');
	let topic = $state<string>(DEFAULT_TOPICS[0]);
	let contentType = $state<ContentType>('beitrag');
	let contentStatus = $state<ContentStatus>('draft');
	let reviewedAt = $state('');
	let reviewInterval = $state('12m');
	let license = $state('CC-BY-SA-4.0');
	let related = $state<string[]>([]);
	let sources = $state<string[]>([]);
	let aiAssist = $state<AiAssistLevel | ''>('');
	let contentMeta = $state<ContentMeta>({});
	let tags = $state<string[]>([]);
	let inlineTagDraft = $state('');
	let folderId = $state<number | null>(null);
	let coverImage = $state('');
	let coverCaption = $state('');
	let bodyMd = $state('');
	let previewHtml = $state(initialData.previewHtml);

	let saving = $state(false);
	let syncingGit = $state(false);
	let syncingGitDirection = $state<'pull' | 'push' | null>(null);
	let uploading = $state(false);
	let dirty = $state(false);
	let localDirty = $state(false);
	let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
	let lastSavedAt = $state<string | null>(null);
	let statusNotice = $state('');
	let errorNotice = $state('');
	let copiedRawMd = $state(false);
	let rawCopyTimer: ReturnType<typeof setTimeout> | null = null;
	let confirmDelete = $state(false);
	let confirmUnpublish = $state(false);
	let confirmDiscardDraft = $state(false);
	let sidebarOpen = $state(false);
	let dark = $state(false);
	let previewLoading = $state(false);
	let previewError = $state('');
	let restorableDraft = $state<LocalDraftSnapshot | null>(null);

	const openCommentCount = $derived(postComments.filter((c) => !c.resolved).length);

	const allTagSuggestions = $derived.by(() => {
		const seen = new Set<string>();
		const out: string[] = [];
		for (const p of posts) {
			for (const t of p.tags ?? []) {
				const key = t.toLowerCase();
				if (seen.has(key)) continue;
				seen.add(key);
				out.push(t);
			}
		}
		for (const t of SUGGESTED_TAGS) {
			const key = t.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			out.push(t);
		}
		return out;
	});

	function cancelAutosaveTimer() {
		if (autosaveTimer !== null) {
			clearTimeout(autosaveTimer);
			autosaveTimer = null;
		}
	}

	function scheduleAutosave() {
		cancelAutosaveTimer();
		if (typeof window === 'undefined') return;
		autosaveTimer = setTimeout(() => {
			autosaveTimer = null;
			if (!localDirty || !selectedPost || saving) return;
			if (!slugValid || publishedSlugChanged) return;
			void savePost(undefined, { autosave: true });
		}, 1000);
	}

	function markLocalEdit() {
		dirty = true;
		localDirty = true;
		scheduleAutosave();
	}

	function setTagsValue(next: string[]) {
		const normalized = normalizeTags(next);
		if (tagsEqual(tags, normalized)) return;
		tags = normalized;
		syncCollabMeta('tags', normalized);
		markLocalEdit();
	}

	function commitInlineTagDraft() {
		if (!inlineTagDraft.trim()) return;
		const additions = inlineTagDraft
			.split(/[,;]/)
			.map((p) => normalizeSingleTag(p))
			.filter((t): t is string => Boolean(t));
		inlineTagDraft = '';
		if (additions.length > 0) {
			setTagsValue([...tags, ...additions]);
		}
	}

	$effect(() => {
		if (typeof document !== 'undefined') {
			dark = document.documentElement.getAttribute('data-theme') === 'dark';
		}
	});

	function toggleTheme() {
		dark = !dark;
		const next = dark ? 'dark' : 'light';
		document.documentElement.setAttribute('data-theme', next);
		try {
			localStorage.setItem('nyxta-blog-theme', next);
		} catch {}
	}

	beforeNavigate((navigation) => {
		if (localDirty && !saving && typeof window !== 'undefined') {
			const ok = window.confirm(
				'Du hast noch nicht gespeicherte Änderungen. Seite wirklich verlassen?'
			);
			if (!ok) {
				navigation.cancel();
			}
		}
	});

	let previewProseEl: HTMLElement | undefined = $state();
	let rawFileInput: HTMLInputElement | undefined = $state();
	let rawTextareaEl: HTMLTextAreaElement | undefined = $state();
	let canvasWidth = $state(0);
	let titleTextareaEl: HTMLTextAreaElement | undefined = $state();
	let excerptTextareaEl: HTMLTextAreaElement | undefined = $state();

	function autosizeTextarea(el: HTMLTextAreaElement | undefined) {
		if (!el) return;
		el.style.height = 'auto';
		el.style.height = `${el.scrollHeight}px`;
	}

	$effect(() => {
		// Reflow both fields when an inspector opens or the writing column changes width.
		void canvasWidth;
		void title;
		autosizeTextarea(titleTextareaEl);
	});

	$effect(() => {
		void canvasWidth;
		void excerpt;
		autosizeTextarea(excerptTextareaEl);
	});

	$effect(() => {
		const el = previewProseEl;
		if (!el) return;
		return attachCodeCopy(el);
	});

	const selectedPost = $derived(posts.find((p) => p.id === selectedId) ?? null);
	const knownSlugs = $derived(new Set(posts.flatMap((p) => [p.slug, ...(p.old_slugs ?? [])])));
	const hasPendingUpdateDraft = $derived(selectedPost ? hasUpdateDraft(selectedPost) : false);
	const selectedLiveUrl = $derived(selectedPost ? contentUrlForItem(selectedPost) : '/');
	const selectedArticleStats = $derived(
		selectedPost ? (articleStatsById[selectedPost.id] ?? null) : null
	);
	const selectedArticleTrend = $derived.by(() => {
		if (!selectedArticleStats) return null;
		const { last7dViews, prev7dViews, weekTrendPct } = selectedArticleStats;
		if (prev7dViews === 0 && last7dViews > 0) {
			return { text: 'Neu', tone: 'new' as const };
		}
		if (weekTrendPct === null || (last7dViews === 0 && prev7dViews === 0)) {
			return null;
		}
		if (weekTrendPct === 0) {
			return { text: '0 %', tone: 'flat' as const };
		}
		const sign = weekTrendPct > 0 ? '+' : '';
		return {
			text: `${sign}${weekTrendPct.toFixed(1).replace('.', ',')} %`,
			tone: weekTrendPct > 0 ? ('up' as const) : ('down' as const)
		};
	});
	const totalLast7dViews = $derived.by(() => {
		let sum = 0;
		for (const post of posts) {
			if (post.status !== 'published') continue;
			sum += articleStatsById[post.id]?.last7dViews ?? 0;
		}
		return sum;
	});

	const folderTree = $derived(
		buildFolderTree(
			folders,
			posts.map((p) => p.folder_id)
		)
	);

	const folderOptions = $derived(flattenFolderOptions(folders));

	const unfiledCount = $derived(posts.filter((p) => p.folder_id === null).length);

	const activeFolderName = $derived.by(() => {
		if (selectedFolderId === 'all') return 'Alle Beiträge';
		if (selectedFolderId === 'unfiled') return 'Ohne Ordner';
		return buildFolderBreadcrumb(selectedFolderId, folders) || 'Ordner';
	});

	const wordCount = $derived.by(() => {
		const plain = bodyMd
			.replace(/```[\s\S]*?```/g, ' ')
			.replace(/`[^`]*`/g, ' ')
			.replace(/[#>*_`[\]()-]/g, ' ')
			.trim();
		return plain ? plain.split(/\s+/).length : 0;
	});

	const readingMinutes = $derived(Math.max(1, Math.round(wordCount / 210)));

	const slugValid = $derived(!slug.trim() || isValidSlug(slug.trim()));
	const publishedSlugChanged = $derived(
		Boolean(
			selectedPost &&
				selectedPost.status === 'published' &&
				slug.trim() &&
				slug.trim() !== selectedPost.slug
		)
	);
	const detailsHasWarning = $derived(!slugValid || publishedSlugChanged);

	// Persist unsaved edits locally so reload never destroys work
	$effect(() => {
		if (!dirty || selectedId === null || typeof localStorage === 'undefined') return;
		const snapshot: LocalDraftSnapshot = {
			title,
			slug,
			excerpt,
			topic,
			tags: [...tags],
			folderId,
			coverImage,
			coverCaption,
			bodyMd,
			savedAt: Date.now()
		};
		try {
			localStorage.setItem(draftKey(selectedId), JSON.stringify(snapshot));
		} catch {}
	});

	const visibleSectionCount = $derived(
		sectionSettings.length > 0
			? sectionSettings.filter((s) => s.visible).length
			: CONTENT_TYPES.length
	);

	const counts = $derived({
		all: posts.length,
		draft: posts.filter((p) => p.status !== 'published' || hasUpdateDraft(p)).length,
		published: posts.filter((p) => p.status === 'published').length
	});

	const hasActiveExplorerFilter = $derived(
		Boolean(searchQuery.trim() || filter !== 'all' || typeFilter !== 'all')
	);

	const explorerPosts = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		const list = posts.filter((p) => {
			if (filter === 'draft' && p.status === 'published' && !hasUpdateDraft(p)) return false;
			if (filter === 'published' && p.status !== 'published') return false;
			if (typeFilter !== 'all' && p.type !== typeFilter) return false;
			if (!q) return true;
			return (
				p.title.toLowerCase().includes(q) ||
				(p.draft_revision?.title?.toLowerCase().includes(q) ?? false) ||
				p.slug.toLowerCase().includes(q) ||
				p.topic.toLowerCase().includes(q) ||
				p.excerpt.toLowerCase().includes(q) ||
				(p.draft_revision?.excerpt?.toLowerCase().includes(q) ?? false) ||
				(p.tags ?? []).some((t) => t.toLowerCase().includes(q))
			);
		});
		if (postSort === 'title') {
			return [...list].sort((a, b) =>
				(a.title || '').localeCompare(b.title || '', 'de', { sensitivity: 'base' })
			);
		}
		if (postSort === 'issue') {
			return [...list].sort((a, b) => (b.issue_number ?? -1) - (a.issue_number ?? -1));
		}
		return [...list].sort((a, b) => {
			const aTime = Math.max(
				new Date(a.updated_at).getTime(),
				a.draft_revision ? new Date(a.draft_revision.updated_at).getTime() : 0
			);
			const bTime = Math.max(
				new Date(b.updated_at).getTime(),
				b.draft_revision ? new Date(b.draft_revision.updated_at).getTime() : 0
			);
			return bTime - aTime;
		});
	});

	const postsByFolder = $derived.by(() => {
		const map = new Map<number | null, Post[]>();
		for (const p of explorerPosts) {
			const key = p.folder_id ?? null;
			const bucket = map.get(key) ?? [];
			bucket.push(p);
			map.set(key, bucket);
		}
		return map;
	});

	const unfiledExplorerPosts = $derived(postsByFolder.get(null) ?? []);

	const effectiveSlug = $derived((slug || slugify(title)).trim());
	const publishReadiness = $derived.by(() => {
		const hasTitle = Boolean(title.trim()) && !isPlaceholderTitle(title);
		const hasExcerpt = Boolean(excerpt.trim());
		const hasBody = wordCount > 0;
		const slugOk = slugValid && Boolean(effectiveSlug);
		const slugIsPlaceholder = isPlaceholderSlug(effectiveSlug);
		const noOpenComments = openCommentCount === 0;
		return {
			hasTitle,
			titleHint: titleHints(title)[0] ?? '',
			hasExcerpt,
			excerptHint: excerptHints(excerpt)[0] ?? '',
			hasBody,
			slugOk,
			slugIsPlaceholder,
			noOpenComments,
			canPublish: hasBody && slugOk
		};
	});

	const quickActions = $derived.by<QuickAction[]>(() => {
		const list: QuickAction[] = [
			{
				id: 'new-post',
				label: 'Neuen Eintrag / Use Case / Regel anlegen',
				hint: selectedFolderId === 'all' || selectedFolderId === 'unfiled' ? 'Mit Vorlage oder leer' : `In „${activeFolderName}“`,
				keywords: ['neu', 'entwurf', 'beitrag', 'use case', 'regel', 'vorlage', 'create', 'post'],
				run: () => void requestCreateNewPost()
			},
			{
				id: 'manage-templates',
				label: 'Vorlagen (Use Cases & Regeln) verwalten',
				hint: `${templates.length} Vorlagen`,
				keywords: ['vorlagen', 'templates', 'blueprint', 'use case', 'regel', 'geruest'],
				run: () => (templatesModalOpen = true)
			},
			{
				id: 'manage-sections',
				label: 'Bereiche & Navbar-Sichtbarkeit',
				hint: `${visibleSectionCount}/${CONTENT_TYPES.length} sichtbar`,
				keywords: ['bereiche', 'navbar', 'sichtbarkeit', 'ausblenden', 'use cases', 'regeln'],
				run: () => (sectionsModalOpen = true)
			},
			{
				id: 'manage-topics',
				label: 'Themen verwalten',
				hint: `${configuredTopics.length} Themen`,
				keywords: ['themen', 'topics', 'fachgebiet'],
				run: () => (topicsModalOpen = true)
			},
			{
				id: 'site-check',
				label: 'Website prüfen',
				keywords: ['pruefen', 'website', 'befunde', 'fehler', 'hinweise', 'links', 'regeln'],
				run: () => void openSiteCheck('all')
			},
			...(selectedPost
				? [
						{
							id: 'post-check',
							label: 'Diesen Beitrag prüfen',
							keywords: ['pruefen', 'beitrag', 'befunde', 'fehler', 'hinweise', 'regeln'],
							run: () => void openSiteCheck('post')
						}
					]
				: []),
			{
				id: 'mode-editor',
				label: 'Ansicht: Editor',
				shortcut: 'Alt+1',
				keywords: ['editor', 'schreiben', 'ansicht', 'modus'],
				run: () => switchMode('editor')
			},
			{
				id: 'mode-markdown',
				label: 'Ansicht: Markdown-Quelltext',
				shortcut: 'Alt+2',
				keywords: ['markdown', 'quelltext', 'raw', 'md'],
				run: () => switchMode('markdown')
			},
			{
				id: 'mode-preview',
				label: 'Ansicht: Live-Vorschau',
				shortcut: 'Alt+3',
				keywords: ['vorschau', 'preview', 'lesen'],
				run: () => switchMode('preview')
			},
			{
				id: 'toggle-details',
				label: detailsOpen ? 'Beitragsdetails schließen' : 'Beitragsdetails öffnen',
				shortcut: 'Alt+D',
				keywords: ['details', 'slug', 'titelbild', 'tags', 'metadaten'],
				run: toggleDetailsPanel
			},
			{
				id: 'toggle-comments',
				label: commentsOpen ? 'Kommentare schließen' : 'Redaktionskommentare öffnen',
				hint: openCommentCount > 0 ? `${openCommentCount} offen` : undefined,
				shortcut: 'Alt+C',
				keywords: ['kommentare', 'review', 'feedback'],
				run: toggleCommentsPanel
			},
			...(spellcheckStatus.configured
				? [
						{
							id: 'run-spellcheck',
							label: 'KI-Prüfung: Rechtschreibung & Grammatik',
							hint: spellcheckStatus.model,
							keywords: ['ki', 'ai', 'rechtschreibung', 'grammatik', 'lektorat', 'pruefung', 'openrouter'],
							run: () => void runAiSpellcheck()
						},
						{
							id: 'find-glossary-terms',
							label: 'KI: Fachbegriffe für das Glossar finden',
							keywords: ['ki', 'ai', 'glossar', 'fachbegriffe', 'begriffe', 'definition', 'synonyme'],
							run: openGlossarySearch
						}
					]
				: []),
			{
				id: 'toggle-sidebar',
				label: sidebarCollapsed ? 'Seitenleiste einblenden' : 'Seitenleiste ausblenden',
				shortcut: 'Strg+\\',
				keywords: ['seitenleiste', 'sidebar', 'fokus', 'zen'],
				run: toggleSidebar
			},
			{
				id: 'open-analytics',
				label: 'Statistik (Umami) öffnen',
				hint: '/cms/analytics',
				keywords: ['statistik', 'umami', 'analytics', 'reichweite', 'besucher', 'aufrufe', 'dashboard'],
				run: () => void goto('/cms/analytics')
			},
			{
				id: 'toggle-theme',
				label: dark ? 'Hellen Modus aktivieren' : 'Dunklen Modus aktivieren',
				keywords: ['theme', 'dark', 'light', 'dunkel', 'hell', 'farbschema'],
				run: toggleTheme
			}
		];
		if (gitSyncStatus.configured) {
			list.push(
				{
					id: 'git-pull',
					label: 'Git-Sync: Pull aus GitHub',
					hint: gitSyncStatus.repo || undefined,
					keywords: ['git', 'pull', 'github', 'sync', 'laden'],
					run: () => void triggerGitPull()
				},
				{
					id: 'git-push',
					label: 'Git-Sync: Push nach GitHub',
					hint: gitSyncStatus.repo || undefined,
					keywords: ['git', 'push', 'github', 'sync', 'speichern'],
					run: () => void triggerFullGitSync()
				}
			);
		}
		list.push({
			id: 'shortcuts',
			label: 'Tastaturkürzel anzeigen',
			shortcut: '?',
			keywords: ['hilfe', 'shortcuts', 'tastatur', 'befehle'],
			run: () => (shortcutsOpen = true)
		});
		return list;
	});

	function resetListFilters() {
		searchQuery = '';
		filter = 'all';
		typeFilter = 'all';
		selectedFolderId = 'all';
	}

	async function copyRawMarkdown() {
		if (typeof navigator === 'undefined' || !navigator.clipboard) return;
		try {
			await navigator.clipboard.writeText(bodyMd);
			copiedRawMd = true;
			if (rawCopyTimer) clearTimeout(rawCopyTimer);
			rawCopyTimer = setTimeout(() => {
				copiedRawMd = false;
			}, 1800);
		} catch {}
	}

	function formatSyncTime(iso: string | null): string {
		if (!iso) return '';
		try {
			return new Date(iso).toLocaleTimeString('de-DE', {
				hour: '2-digit',
				minute: '2-digit'
			});
		} catch {
			return '';
		}
	}

	function formatGitSyncHint(res?: GitSyncResult): string {
		if (!res || res.skipped) return '';
		if (res.error) return ' · Git-Sync fehlgeschlagen';
		if (res.unchanged) return ' · Git aktuell';
		if (res.synced) return ' · Git synchronisiert';
		return '';
	}

	function syncUrlPostId(postId: number | null) {
		if (typeof window === 'undefined') return;
		try {
			const url = new URL(window.location.href);
			if (postId === null) url.searchParams.delete('id');
			else url.searchParams.set('id', String(postId));
			replaceState(url, {});
		} catch {}
	}

	function loadPostIntoEditor(post: Post | null, keepPreview = false, updateUrl = true) {
		cancelAutosaveTimer();
		confirmDelete = false;
		confirmUnpublish = false;
		confirmDiscardDraft = false;
		publishMenuOpen = false;
		errorNotice = '';
		statusNotice = '';
		previewError = '';
		restorableDraft = null;
		inlineTagDraft = '';
		postComments = [];
		activeCommentId = null;
		pendingCommentQuote = '';
		claudeErrors = {};
		taskRun = null;
		if (!post) {
			selectedId = null;
			title = '';
			slug = '';
			excerpt = '';
			topic = configuredTopics[0]?.name ?? DEFAULT_TOPICS[0];
			contentType = 'beitrag';
			contentStatus = 'draft';
			reviewedAt = '';
			reviewInterval = '12m';
			license = 'CC-BY-SA-4.0';
			related = [];
			sources = [];
			aiAssist = '';
			contentMeta = {};
			tags = [];
			folderId = null;
			coverImage = '';
			coverCaption = '';
			bodyMd = '';
			previewHtml = '';
			lastSavedAt = null;
			dirty = false;
			localDirty = false;
			if (updateUrl) syncUrlPostId(null);
			return;
		}
		const editable = getEditablePostFields(post);
		selectedId = post.id;
		title = editable.title;
		slug = editable.slug;
		slugTouched = true;
		excerpt = editable.excerpt;
		topic = editable.topic;
		contentType = editable.type ?? 'beitrag';
		contentStatus = post.status ?? 'draft';
		reviewedAt = editable.reviewed_at ?? '';
		reviewInterval = editable.review_interval ?? '12m';
		license = editable.license || defaultLicenseForType(editable.type ?? 'beitrag');
		related = [...(editable.related ?? [])];
		sources = [...(editable.sources ?? [])];
		aiAssist = editable.ai_assist ?? '';
		contentMeta = { ...(editable.meta ?? {}) };
		tags = normalizeTags(editable.tags);
		folderId = editable.folder_id;
		coverImage = editable.cover_image || '';
		coverCaption = editable.cover_caption || '';
		bodyMd = editable.body_md;
		lastSavedAt = hasUpdateDraft(post) ? post.draft_revision.updated_at : post.updated_at;
		dirty = false;
		localDirty = false;
		sidebarOpen = false;
		if (updateUrl) syncUrlPostId(post.id);

		const savedLocal = readLocalDraft(post.id);
		if (
			savedLocal &&
			(savedLocal.bodyMd !== editable.body_md ||
				savedLocal.title !== editable.title ||
				savedLocal.excerpt !== editable.excerpt ||
				!tagsEqual(normalizeTags(savedLocal.tags), normalizeTags(editable.tags)))
		) {
			restorableDraft = savedLocal;
		}

		if (!keepPreview) {
			previewHtml = '';
			if (editorMode === 'preview') {
				void refreshPreview(editable.body_md);
			}
		}
	}

	function restoreLocalDraft() {
		if (!restorableDraft) return;
		title = restorableDraft.title;
		slug = restorableDraft.slug;
		excerpt = restorableDraft.excerpt;
		topic = restorableDraft.topic;
		tags = normalizeTags(restorableDraft.tags);
		folderId = restorableDraft.folderId;
		coverImage = restorableDraft.coverImage;
		coverCaption = restorableDraft.coverCaption;
		bodyMd = restorableDraft.bodyMd;
		syncCollabMeta('title', title);
		syncCollabMeta('slug', slug);
		syncCollabMeta('excerpt', excerpt);
		syncCollabMeta('topic', topic);
		syncCollabMeta('tags', tags);
		syncCollabMeta('folderId', folderId);
		syncCollabMeta('coverImage', coverImage);
		syncCollabMeta('coverCaption', coverCaption);
		notionEditorRef?.applyExternalMarkdown(bodyMd);
		restorableDraft = null;
		markLocalEdit();
		statusNotice = 'Lokaler Entwurf wiederhergestellt';
	}

	function dismissLocalDraft() {
		clearLocalDraft(selectedId);
		restorableDraft = null;
	}

	async function flushBeforeSwitch(): Promise<boolean> {
		cancelAutosaveTimer();
		if (!localDirty || !selectedPost) return true;
		if (!slugValid) {
			detailsOpen = true;
			errorNotice = 'Ungültiger URL-Slug — bitte zuerst korrigieren.';
			return false;
		}
		if (publishedSlugChanged) {
			return true;
		}
		return savePost(undefined, { autosave: true });
	}

	let requestedPostId: number | null = null;

	async function requestSelectPost(post: Post) {
		requestedPostId = post.id;
		if (post.id === selectedId) {
			sidebarOpen = false;
			return;
		}
		sidebarOpen = false;
		const ok = await flushBeforeSwitch();
		if (!ok) return;
		const current = await fetchCurrentPost(post);
		if (requestedPostId === post.id) loadPostIntoEditor(current);
	}

	/** The sidebar copy can be outdated when a colleague or the connector changed the post meanwhile. */
	async function fetchCurrentPost(post: Post): Promise<Post> {
		try {
			const res = await fetch(`/api/posts/${post.id}`);
			if (!res.ok) return post;
			const { post: current } = (await res.json()) as { post: Post };
			posts = posts.map((p) => (p.id === current.id ? current : p));
			return current;
		} catch {
			return post;
		}
	}

	function requestCreateNewPost(
		targetFolderId?: number | null,
		initialType?: ContentType
	) {
		sidebarOpen = false;
		const fallbackFolderId = typeof selectedFolderId === 'number' ? selectedFolderId : null;
		const resolvedFolderId = targetFolderId !== undefined ? targetFolderId : fallbackFolderId;
		const resolvedType =
			initialType ?? (typeFilter !== 'all' ? typeFilter : 'beitrag');
		newPostModalState = {
			open: true,
			folderId: resolvedFolderId,
			type: resolvedType
		};
	}

	if (initialData.selectedId) {
		const initial = initialData.posts.find((p) => p.id === initialData.selectedId) ?? null;
		if (initial) {
			loadPostIntoEditor(initial, true, false);
		}
	}

	async function refreshPreview(markdown: string) {
		previewLoading = true;
		previewError = '';
		try {
			const res = await fetch('/api/preview', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ markdown, currentSlug: slug })
			});
			if (!res.ok) throw new Error('Vorschau konnte nicht geladen werden.');
			const out = (await res.json()) as { html: string };
			previewHtml = out.html;
		} catch (e) {
			previewError = e instanceof Error ? e.message : 'Vorschau fehlgeschlagen.';
		} finally {
			previewLoading = false;
		}
	}

	function switchMode(next: 'editor' | 'markdown' | 'preview') {
		if (next === 'editor' && rawSyncTimer !== null) {
			clearTimeout(rawSyncTimer);
			rawSyncTimer = null;
			notionEditorRef?.applyExternalMarkdown(bodyMd);
		}
		editorMode = next;
		if (next === 'editor') {
			const editorSynced = !collabSession || collabSynced || collabFallbackReady;
			if (
				editorSynced &&
				notionEditorRef &&
				bodyMd.trim().length > 0 &&
				notionEditorRef.getCurrentMarkdown().trim().length === 0
			) {
				notionEditorRef.applyExternalMarkdown(bodyMd);
			}
		} else if (next === 'preview') {
			void refreshPreview(bodyMd);
		}
	}

	$effect(() => {
		const postId = selectedId;
		void collabResetNonce;
		if (postId === null || typeof window === 'undefined') {
			collabSession = null;
			collabSynced = false;
			collabFallbackReady = false;
			collabPeers = [];
			collabStatus = 'offline';
			pendingSeedPost = null;
			return;
		}

		collabSynced = false;
		collabFallbackReady = false;
		collabEditorReady = false;
		collabPeers = [];
		pendingSeedPost = null;

		const session = new PostCollabSession(postId, {
			onStatusChange: (status) => {
				collabStatus = status;
			},
			onPeersChange: (peers) => {
				collabPeers = peers;
				if (peers.length > 1) {
					restorableDraft = null;
				}
			},
			onSeedRequested: (seedPost) => {
				pendingSeedPost = seedPost;
			},
			onSynced: () => {
				collabSynced = true;
				collabFallbackReady = false;
			},
			onFallbackLocal: () => {
				if (collabSynced) return;
				collabFallbackReady = true;
				if (
					notionEditorRef &&
					bodyMd.trim().length > 0 &&
					notionEditorRef.getCurrentMarkdown().trim().length === 0
				) {
					notionEditorRef.seedMarkdown(bodyMd);
				}
			},
			onMetaChange: (changes) => {
				if (changes.title !== undefined && changes.title !== title) title = changes.title;
				if (changes.slug !== undefined && changes.slug !== slug) {
					slug = changes.slug;
					slugTouched = true;
				}
				if (changes.excerpt !== undefined && changes.excerpt !== excerpt) excerpt = changes.excerpt;
				if (changes.topic !== undefined && changes.topic !== topic) topic = changes.topic;
				if (changes.tags !== undefined && !tagsEqual(changes.tags, tags)) {
					tags = normalizeTags(changes.tags);
				}
				if (changes.folderId !== undefined && changes.folderId !== folderId) {
					folderId = changes.folderId;
				}
				if (changes.coverImage !== undefined && changes.coverImage !== coverImage) {
					coverImage = changes.coverImage;
				}
				if (changes.coverCaption !== undefined && changes.coverCaption !== coverCaption) {
					coverCaption = changes.coverCaption;
				}
				if (collabSynced) dirty = true;
			},
			onSaved: ({ post: savedPost, savedBy, connectorFields }) => {
				posts = posts.map((p) => (p.id === savedPost.id ? savedPost : p));
				if (selectedId === savedPost.id) {
					const editable = getEditablePostFields(savedPost);
					slug = editable.slug;
					folderId = editable.folder_id;
					if (connectorFields?.includes('topic')) topic = editable.topic;
					if (connectorFields?.includes('tags')) tags = normalizeTags(editable.tags);
					if (connectorFields?.includes('related')) related = editable.related;
					if (connectorFields?.includes('meta')) contentMeta = editable.meta;
					lastSavedAt = hasUpdateDraft(savedPost)
						? savedPost.draft_revision.updated_at
						: savedPost.updated_at;
					// A connector save does not contain local edits that are still waiting for autosave.
					if (
						!(connectorFields && localDirty) &&
						bodyMd === editable.body_md &&
						title === editable.title &&
						excerpt === editable.excerpt &&
						tagsEqual(tags, normalizeTags(editable.tags))
					) {
						dirty = false;
						localDirty = false;
						cancelAutosaveTimer();
						clearLocalDraft(savedPost.id);
						restorableDraft = null;
					}
					if (connectorFields) {
						statusNotice = `Über Konnektor geändert von ${savedBy}`;
					} else if (savedBy !== data.session.author_name) {
						statusNotice = hasUpdateDraft(savedPost)
							? `Änderungsentwurf gespeichert von ${savedBy}`
							: `Gespeichert von ${savedBy}`;
					}
				}
			},
			onCommentsChange: (nextComments) => {
				if (selectedId === postId) {
					postComments = nextComments;
				}
			},
			onExternalReset: (reason) => {
				if (reason === 'deleted') {
					errorNotice = 'Dieser Beitrag wurde von einem anderen Redakteur gelöscht.';
					return;
				}
				void (async () => {
					try {
						const res = await fetch(`/api/posts/${postId}`);
						if (!res.ok) return;
						const out = (await res.json()) as { post?: Post };
						if (out.post && selectedId === postId) {
							posts = posts.map((p) => (p.id === out.post!.id ? out.post! : p));
							loadPostIntoEditor(out.post, false, false);
							collabResetNonce++;
							statusNotice = 'Beitrag extern aktualisiert (neu geladen)';
						}
					} catch {}
				})();
			}
		});

		collabSession = session;

		return () => {
			if (rawSyncTimer !== null) {
				clearTimeout(rawSyncTimer);
				rawSyncTimer = null;
			}
			session.destroy();
			if (collabSession === session) {
				collabSession = null;
			}
		};
	});

	$effect(() => {
		const postId = selectedId;
		if (postId === null || typeof window === 'undefined') {
			postComments = [];
			activeCommentId = null;
			pendingCommentQuote = '';
			return;
		}
		let cancelled = false;
		void (async () => {
			try {
				const res = await fetch(`/api/posts/${postId}/comments`);
				if (!res.ok || cancelled) return;
				const out = (await res.json()) as { comments?: PostComment[] };
				if (!cancelled && Array.isArray(out.comments)) {
					postComments = out.comments;
				}
			} catch {}
		})();
		return () => {
			cancelled = true;
		};
	});

	async function openCoverDetails() {
		commentsOpen = false;
		detailsOpen = true;
		await tick();
		detailsInspector?.focusCover();
	}

	/** The check reads the saved version, so fresh edits are saved first like when switching posts. */
	async function openSiteCheck(scope: SiteCheckScopeChoice) {
		sidebarOpen = false;
		if (await flushBeforeSwitch()) siteCheckScope = scope;
	}

	async function openFinding(postId: number, field?: string) {
		siteCheckScope = null;
		const post = posts.find((p) => p.id === postId);
		if (!post) {
			errorNotice = 'Der Beitrag ist in dieser Ansicht nicht mehr vorhanden. Bitte die Seite neu laden.';
			return;
		}
		await requestSelectPost(post);
		if (selectedId !== postId || !field) return;
		commentsOpen = false;
		detailsOpen = field !== 'body_md' && field !== 'title';
		await tick();
		if (isSuggestable(field)) detailsInspector?.focusMetadataSuggestions();
	}

	function toggleDetailsPanel() {
		detailsOpen = !detailsOpen;
		if (detailsOpen) commentsOpen = false;
	}

	function toggleCommentsPanel() {
		commentsOpen = !commentsOpen;
		if (commentsOpen) detailsOpen = false;
	}

	function openCommentsForQuote(quote: string) {
		detailsOpen = false;
		commentsOpen = true;
		pendingCommentQuote = quote;
		commentComposerNonce += 1;
	}

	function selectCommentFromEditor(commentId: string) {
		activeCommentId = commentId;
		detailsOpen = false;
		commentsOpen = true;
	}

	function jumpToCommentQuote(commentId: string) {
		activeCommentId = commentId;
		if (editorMode !== 'editor') {
			editorMode = 'editor';
		}
		queueMicrotask(() => {
			const found = notionEditorRef?.focusCommentHighlight(commentId);
			if (!found) {
				statusNotice = 'Textstelle wurde im Text verändert oder entfernt';
			}
		});
	}

	/** The server checks a suggestion against the saved text, so save fresh edits first. */
	async function saveBeforeSuggestion(postId: number): Promise<void> {
		while (saving) await new Promise((resolve) => setTimeout(resolve, 50));
		if (selectedId !== postId || !localDirty) return;
		if (!slugValid || publishedSlugChanged) {
			throw new Error('Der Text ist noch nicht gespeichert. Bitte zuerst den URL-Slug in den Details klären.');
		}
		await savePost(undefined, { autosave: true });
	}

	async function createComment(
		quote: string,
		body: string,
		suggestion?: string,
		answerNow = true
	): Promise<boolean> {
		if (!selectedPost) return false;
		const postId = selectedPost.id;
		commentSubmitting = true;
		errorNotice = '';
		try {
			if (suggestion !== undefined) await saveBeforeSuggestion(postId);
			const res = await fetch(`/api/posts/${postId}/comments`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ quote, body, suggestion })
			});
			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { message?: string };
				throw new Error(err.message || 'Kommentar konnte nicht gespeichert werden.');
			}
			const out = (await res.json()) as { comment: PostComment; comments: PostComment[] };
			if (selectedId !== postId) return true;
			postComments = out.comments;
			if (pendingCommentQuote === quote) pendingCommentQuote = '';
			activeCommentId = out.comment.id;
			if (answerNow && claudeEnabled && mentionTask(body)) void askClaude(out.comment.id);
			return true;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Kommentar fehlgeschlagen';
			return false;
		} finally {
			commentSubmitting = false;
		}
	}

	async function replyToComment(
		commentId: string,
		body: string,
		suggestion?: string
	): Promise<boolean> {
		if (!selectedPost) return false;
		const postId = selectedPost.id;
		errorNotice = '';
		try {
			if (suggestion !== undefined) await saveBeforeSuggestion(postId);
			const res = await fetch(
				`/api/posts/${postId}/comments/${encodeURIComponent(commentId)}`,
				{
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ action: 'reply', body, suggestion })
				}
			);
			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { message?: string };
				throw new Error(err.message || 'Antwort konnte nicht gespeichert werden.');
			}
			const out = (await res.json()) as { comments: PostComment[] };
			if (selectedId !== postId) return true;
			postComments = out.comments;
			if (claudeEnabled && mentionTask(body)) void askClaude(commentId);
			return true;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Antwort fehlgeschlagen';
			return false;
		}
	}

	const claudeEnabled = $derived(spellcheckStatus.configured);

	/** One paid request: answers `body` as a new reply, or without it the comment's open task. */
	async function requestClaude(postId: number, commentId: string, body?: string) {
		askingIds = [...askingIds, commentId];
		claudeErrors = { ...claudeErrors, [commentId]: '' };
		let status = 0;
		let message = '';
		let out: {
			comments?: PostComment[];
			suggestion?: string | null;
			suggestionRejected?: boolean;
			message?: string;
		} = {};
		try {
			const res = await fetch(
				`/api/posts/${postId}/comments/${encodeURIComponent(commentId)}/claude`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ body })
				}
			);
			status = res.status;
			out = await res.json().catch(() => ({}));
			if (!res.ok) message = out.message || 'Claude konnte nicht antworten.';
		} catch {
			message = 'Verbindung unterbrochen. Bitte prüfen, ob schon eine Antwort da ist.';
		} finally {
			askingIds = askingIds.filter((id) => id !== commentId);
		}
		if (selectedId === postId) {
			if (out.comments) postComments = out.comments;
			claudeErrors = { ...claudeErrors, [commentId]: message };
		}
		return { ...out, status, message };
	}

	async function askClaude(commentId: string, body?: string): Promise<boolean> {
		if (!selectedPost) return false;
		const postId = selectedPost.id;
		errorNotice = '';
		try {
			await saveBeforeSuggestion(postId);
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Speichern fehlgeschlagen';
			return false;
		}
		statusNotice = 'Claude antwortet …';
		const out = await requestClaude(postId, commentId, body);
		if (selectedId === postId) {
			errorNotice = out.message;
			if (out.message) {
				statusNotice = '';
			} else if (out.suggestionRejected) {
				statusNotice = 'Claude hat geantwortet, der neue Vorschlag passte aber nicht zur Textstelle';
			} else {
				statusNotice = out.suggestion
					? 'Claude hat einen neuen Vorschlag gemacht'
					: 'Claude hat geantwortet';
			}
		}
		return Boolean(out.comments);
	}

	async function runClaudeTasks(): Promise<void> {
		if (!selectedPost || tasksRunning) return;
		const postId = selectedPost.id;
		const ids = postComments.filter((c) => openTask(c)).map((c) => c.id);
		tasksRunning = true;
		errorNotice = '';
		try {
			await saveBeforeSuggestion(postId);
			for (const [index, id] of ids.entries()) {
				if (selectedId !== postId) return;
				const comment = postComments.find((c) => c.id === id);
				const task = comment && openTask(comment);
				if (!task || askingIds.includes(id)) continue;
				taskRun = { ids, current: index + 1 };
				const out = await requestClaude(postId, id);
				if (out.status === 429) {
					if (selectedId === postId) errorNotice = out.message;
					// Searches have their own limit, the other tasks may still go through.
					if (!asksForSearch(task)) break;
				}
			}
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'KI-Aufträge fehlgeschlagen';
		} finally {
			tasksRunning = false;
		}
	}

	async function toggleResolveComment(commentId: string, resolved: boolean): Promise<void> {
		if (!selectedPost) return;
		errorNotice = '';
		try {
			const res = await fetch(
				`/api/posts/${selectedPost.id}/comments/${encodeURIComponent(commentId)}`,
				{
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ action: resolved ? 'resolve' : 'reopen' })
				}
			);
			if (!res.ok) throw new Error('Status konnte nicht geändert werden.');
			const out = (await res.json()) as { comments: PostComment[] };
			postComments = out.comments;
			if (resolved && activeCommentId === commentId) {
				activeCommentId = null;
			}
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Kommentar-Status fehlgeschlagen';
		}
	}

	async function removeComment(commentId: string): Promise<void> {
		if (!selectedPost) return;
		errorNotice = '';
		try {
			const res = await fetch(
				`/api/posts/${selectedPost.id}/comments/${encodeURIComponent(commentId)}`,
				{ method: 'DELETE' }
			);
			if (!res.ok) throw new Error('Kommentar konnte nicht gelöscht werden.');
			const out = (await res.json()) as { comments: PostComment[] };
			postComments = out.comments;
			if (activeCommentId === commentId) activeCommentId = null;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Löschen fehlgeschlagen';
		}
	}

	function setExcerptValue(next: string) {
		excerpt = next;
		syncCollabMeta('excerpt', next);
		markLocalEdit();
	}

	async function suggestMetadata(): Promise<void> {
		if (!selectedPost || suggestingMetadataIds.includes(selectedPost.id)) return;
		const postId = selectedPost.id;
		const currentBody =
			editorMode === 'editor' && notionEditorRef
				? notionEditorRef.getCurrentMarkdown() || bodyMd
				: bodyMd;
		const { [postId]: _previous, ...others } = metadataSuggestions;
		metadataSuggestions = others;
		metadataNotices = { ...metadataNotices, [postId]: '' };
		suggestingMetadataIds = [...suggestingMetadataIds, postId];
		let notice: string;
		try {
			const res = await fetch(`/api/posts/${postId}/metadata-suggestions`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title,
					excerpt,
					body_md: currentBody,
					type: contentType,
					slug,
					topic,
					tags,
					related,
					sources,
					meta: contentMeta
				})
			});
			const out = (await res.json().catch(() => ({}))) as MetadataSuggestions & {
				message?: string;
			};
			if (!res.ok) throw new Error(out.message || 'Claude konnte nicht antworten.');
			metadataSuggestions = { ...metadataSuggestions, [postId]: out };
			const fields = [
				out.excerpt && 'Kurzbeschreibung',
				out.topic && 'Thema',
				out.tags.length > 0 && 'Tags',
				out.slug && 'Slug',
				out.related.length > 0 && 'Verwandte Slugs',
				out.sources.length > 0 && 'Quellen'
			].filter(Boolean);
			notice =
				fields.length > 0
					? `Vorschläge von Claude stehen bei: ${fields.join(', ')}.`
					: 'Claude hat keinen besseren Vorschlag.';
		} catch (e) {
			notice = e instanceof Error ? e.message : 'Claude konnte nicht antworten.';
		} finally {
			suggestingMetadataIds = suggestingMetadataIds.filter((id) => id !== postId);
		}
		metadataNotices = { ...metadataNotices, [postId]: notice };
	}

	async function runAiSpellcheck(): Promise<void> {
		if (!selectedPost || spellcheckRunning) return;
		if (!spellcheckStatus.configured) {
			errorNotice = 'KI-Prüfung ist nicht konfiguriert (OPENROUTER_API_KEY fehlt).';
			return;
		}
		const currentBody =
			editorMode === 'editor' && notionEditorRef
				? notionEditorRef.getCurrentMarkdown() || bodyMd
				: bodyMd;
		if (!currentBody.trim()) {
			statusNotice = 'Beitrag enthält noch keinen Text zum Prüfen';
			return;
		}

		const targetPostId = selectedPost.id;
		spellcheckRunning = true;
		errorNotice = '';
		statusNotice = 'KI prüft Rechtschreibung und Grammatik …';
		try {
			const res = await fetch(`/api/posts/${targetPostId}/spellcheck`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ body_md: currentBody, title })
			});
			const out = (await res.json().catch(() => ({}))) as {
				issuesCount?: number;
				comments?: PostComment[];
				message?: string;
			};
			if (!res.ok) {
				throw new Error(out.message || 'KI-Prüfung fehlgeschlagen.');
			}
			if (selectedId === targetPostId && Array.isArray(out.comments)) {
				postComments = out.comments;
				detailsOpen = false;
				commentsOpen = true;
				const firstAi = out.comments.find((c) => c.kind === 'spellcheck' && !c.resolved);
				if (firstAi) {
					activeCommentId = firstAi.id;
				}
			}
			const count = out.issuesCount ?? 0;
			statusNotice =
				count === 0
					? 'KI-Prüfung: Keine Rechtschreib- oder Grammatikfehler gefunden'
					: count === 1
						? 'KI-Prüfung: 1 Hinweis im Text markiert'
						: `KI-Prüfung: ${count} Hinweise im Text markiert`;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'KI-Prüfung fehlgeschlagen';
			statusNotice = '';
		} finally {
			spellcheckRunning = false;
		}
	}

	async function applyCommentSuggestion(comment: PostComment): Promise<void> {
		if (!selectedPost || !comment.quote || !comment.suggestion) return;
		applyingSuggestionId = comment.id;
		errorNotice = '';
		try {
			if (editorMode !== 'editor') {
				switchMode('editor');
				await tick();
			}
			// Quotes of spell check findings may repeat; they always mean the first match.
			const replaced =
				notionEditorRef?.replaceCommentQuote(
					comment.quote,
					comment.suggestion,
					comment.kind !== 'spellcheck',
					comment.suggestion_url
				) ?? false;
			if (!replaced) {
				errorNotice =
					'Die Textstelle wurde inzwischen geändert oder kommt mehrmals vor. Es wurde nichts ersetzt.';
				return;
			}
			await toggleResolveComment(comment.id, true);
			statusNotice = `${comment.suggestion_url ? 'Vorschlag mit Link' : 'Vorschlag'} übernommen: „${comment.suggestion}“`;
		} finally {
			applyingSuggestionId = null;
		}
	}

	$effect(() => {
		const seed = pendingSeedPost;
		const session = collabSession;
		const ed = notionEditorRef;
		if (!seed || !session || !ed || !collabEditorReady) return;
		pendingSeedPost = null;
		const sourceMd = localDirty && bodyMd.trim().length > 0 ? bodyMd : seed.body_md || bodyMd;
		if (!collabFallbackReady || ed.getCurrentMarkdown().trim().length === 0) {
			ed.seedMarkdown(sourceMd);
		}
		void session.commitSeed({
			title: seed.title,
			slug: seed.slug,
			excerpt: seed.excerpt,
			topic: seed.topic,
			tags: normalizeTags(seed.tags),
			folderId: seed.folder_id,
			coverImage: seed.cover_image || '',
			coverCaption: seed.cover_caption || ''
		});
	});

	function onTitleInput(value: string) {
		title = value;
		syncCollabMeta('title', value);
		if (!slugTouched) {
			const nextSlug = slugify(value);
			slug = nextSlug;
			syncCollabMeta('slug', nextSlug);
		}
		markLocalEdit();
	}

	function onBodyChange(nextMd: string, meta?: { isRemote?: boolean }) {
		bodyMd = nextMd;
		if (meta?.isRemote) {
			if (collabSynced) dirty = true;
		} else {
			markLocalEdit();
		}
	}

	function onRawBodyInput(nextMd: string) {
		bodyMd = nextMd;
		markLocalEdit();
		if (rawSyncTimer !== null) clearTimeout(rawSyncTimer);
		rawSyncTimer = setTimeout(() => {
			rawSyncTimer = null;
			notionEditorRef?.applyExternalMarkdown(nextMd);
		}, 220);
	}

	async function createNewPost(options?: {
		title?: string;
		type?: ContentType;
		folder_id?: number | null;
		templateId?: number | null;
	}) {
		const ok = await flushBeforeSwitch();
		if (!ok) return;
		saving = true;
		errorNotice = '';
		try {
			const tpl =
				options?.templateId !== null && options?.templateId !== undefined
					? templates.find((t) => t.id === options.templateId) ?? null
					: null;
			const targetType = tpl?.type ?? options?.type ?? 'beitrag';
			const targetFolderId =
				options?.folder_id !== undefined
					? options.folder_id
					: typeof selectedFolderId === 'number'
						? selectedFolderId
						: null;
			const res = await fetch('/api/posts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title: options?.title?.trim() || 'Neuer Entwurf',
					type: targetType,
					excerpt: '',
					topic: tpl?.topic ?? configuredTopics[0]?.name ?? DEFAULT_TOPICS[0],
					tags: tpl?.tags ?? [],
					folder_id: targetFolderId,
					body_md: tpl?.body_md ?? '',
					status: 'draft',
					review_interval:
						tpl?.review_interval ??
						(targetType === 'use-case' || targetType === 'regel' ? '6m' : '12m'),
					license: tpl?.license ?? defaultLicenseForType(targetType),
					meta: tpl?.meta ?? {}
				})
			});
			if (!res.ok) throw new Error('Eintrag konnte nicht angelegt werden.');
			const out = (await res.json()) as {
				post: Post;
				gitSync?: GitSyncResult;
				gitSyncStatus?: GitSyncStatus;
			};
			posts = [out.post, ...posts];
			if (out.gitSyncStatus) gitSyncStatus = out.gitSyncStatus;
			if (targetFolderId !== null) {
				const nextExp = new Set(expandedFolderIds);
				nextExp.add(targetFolderId);
				expandedFolderIds = nextExp;
			}
			newPostModalState = { ...newPostModalState, open: false };
			filter = 'all';
			if (typeFilter !== 'all' && typeFilter !== out.post.type) {
				typeFilter = 'all';
			}
			searchQuery = '';
			editorMode = 'editor';
			loadPostIntoEditor(out.post);
			slugTouched = false;
			statusNotice = tpl
				? `Aus Vorlage „${tpl.name}“ angelegt${formatGitSyncHint(out.gitSync)}`
				: `Neuer Entwurf angelegt${formatGitSyncHint(out.gitSync)}`;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Fehler beim Anlegen';
		} finally {
			saving = false;
		}
	}

	function openGlossarySearch() {
		if (!selectedPost) return;
		const currentBody =
			editorMode === 'editor' && notionEditorRef
				? notionEditorRef.getCurrentMarkdown() || bodyMd
				: bodyMd;
		if (!currentBody.trim()) {
			statusNotice = 'Beitrag enthält noch keinen Text';
			return;
		}
		glossarySearch = { postId: selectedPost.id, title, body_md: currentBody };
	}

	function closeGlossarySearch() {
		glossarySearch = null;
		// The quick switcher is gone by now and cannot take the focus back.
		if (document.activeElement === document.body) glossarySearchBtn?.focus();
	}

	/** Adds the draft to the list. The open post stays as it is. */
	function addGlossaryDraft(draft: CreatedGlossaryDraft) {
		posts = [draft.post, ...posts];
		gitSyncStatus = draft.gitSyncStatus;
		if (filter === 'published') filter = 'all';
		if (typeFilter !== 'glossar') typeFilter = 'all';
		searchQuery = '';
		showBriefNotice(
			`„${draft.post.title}“ als Glossar-Entwurf angelegt${formatGitSyncHint(draft.gitSync)}`
		);
	}

	async function savePost(
		targetStatus?: ContentStatus,
		options: { autosave?: boolean; publishDraft?: boolean } = {}
	): Promise<boolean> {
		if (!selectedPost || saving) return false;
		if (slug.trim() && !isValidSlug(slug.trim())) {
			if (!options.autosave) {
				detailsOpen = true;
				errorNotice = 'Ungültiger URL-Slug (nur Kleinbuchstaben, Ziffern und Bindestriche).';
			}
			return false;
		}
		cancelAutosaveTimer();
		saving = true;
		errorNotice = '';
		const targetPostId = selectedPost.id;
		const wasPublished = selectedPost.status === 'published';
		const editorSynced = !collabSession || collabSynced || collabFallbackReady;
		const liveBodyMd =
			editorMode === 'editor' && notionEditorRef && editorSynced
				? notionEditorRef.getCurrentMarkdown()
				: bodyMd;
		bodyMd = liveBodyMd;
		const sentTitle = title;
		const sentExcerpt = excerpt;
		const sentTopic = topic;
		const sentTags = [...tags];
		const sentFolderId = folderId;
		const sentCoverImage = coverImage;
		const sentCoverCaption = coverCaption;
		const sentSlug = slug || slugify(title);
		const sentRelated = related;
		const sentMeta = contentMeta;
		const sentStatus = targetStatus ?? contentStatus;

		let draftAction: 'save' | 'publish' | undefined;
		if (wasPublished) {
			if (options.publishDraft) {
				draftAction = 'publish';
			} else if (
				targetStatus === 'draft' ||
				targetStatus === 'review' ||
				(!options.autosave && sentStatus !== 'published')
			) {
				draftAction = undefined;
			} else {
				draftAction = 'save';
			}
		}

		try {
			const res = await fetch(`/api/posts/${targetPostId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title: sentTitle,
					slug: sentSlug,
					type: contentType,
					excerpt: sentExcerpt,
					topic: sentTopic,
					tags: sentTags,
					folder_id: sentFolderId,
					cover_image: sentCoverImage || null,
					cover_caption: sentCoverCaption || null,
					body_md: liveBodyMd,
					status: draftAction === 'save' ? 'published' : sentStatus,
					reviewed_at: reviewedAt || null,
					review_interval: reviewInterval || null,
					license: license || defaultLicenseForType(contentType),
					related: sentRelated,
					sources,
					ai_assist: aiAssist || null,
					meta: sentMeta,
					autosave: Boolean(options.autosave),
					...(draftAction ? { draft_action: draftAction } : {})
				})
			});
			if (!res.ok) {
				const errJson = (await res.json().catch(() => null)) as { message?: string } | null;
				const errText =
					errJson?.message || (await res.text().catch(() => '')) || 'Speichern fehlgeschlagen';
				throw new Error(errText);
			}
			const out = (await res.json()) as {
				post: Post;
				gitSync?: GitSyncResult;
				gitSyncStatus?: GitSyncStatus;
			};
			posts = posts.map((p) => (p.id === out.post.id ? out.post : p));
			if (out.gitSyncStatus) gitSyncStatus = out.gitSyncStatus;

			if (selectedId === targetPostId) {
				const editable = getEditablePostFields(out.post);
				slug = editable.slug;
				folderId = editable.folder_id;
				contentType = editable.type;
				contentStatus = out.post.status;
				lastSavedAt = hasUpdateDraft(out.post)
					? out.post.draft_revision.updated_at
					: out.post.updated_at;
				publishMenuOpen = false;
				const currentBody =
					editorMode === 'editor' && notionEditorRef ? notionEditorRef.getCurrentMarkdown() : bodyMd;
				const changedDuringSave =
					currentBody !== liveBodyMd ||
					title !== sentTitle ||
					excerpt !== sentExcerpt ||
					topic !== sentTopic ||
					!tagsEqual(tags, sentTags) ||
					related !== sentRelated ||
					contentMeta !== sentMeta ||
					folderId !== sentFolderId ||
					coverImage !== sentCoverImage ||
					coverCaption !== sentCoverCaption;

				if (changedDuringSave) {
					dirty = true;
					localDirty = true;
					scheduleAutosave();
				} else {
					dirty = false;
					localDirty = false;
					clearLocalDraft(out.post.id);
					restorableDraft = null;
				}
				confirmUnpublish = false;
				confirmDiscardDraft = false;
				const baseLabel =
					draftAction === 'publish'
						? 'Änderungen veröffentlicht'
						: draftAction === 'save'
							? options.autosave
								? 'Änderungsentwurf automatisch gespeichert'
								: hasUpdateDraft(out.post)
									? 'Änderungsentwurf gespeichert'
									: 'Entspricht Live-Version'
							: targetStatus === 'published'
								? 'Veröffentlicht'
								: targetStatus === 'draft'
									? 'Auf Entwurf gesetzt'
									: options.autosave
										? 'Automatisch gespeichert'
										: 'Gespeichert';
				statusNotice = `${baseLabel}${formatGitSyncHint(out.gitSync)}`;
				if (out.gitSync?.error) {
					errorNotice = `Beitrag gespeichert, aber Git-Sync meldet: ${out.gitSync.error}`;
				}
			}
			return true;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Fehler beim Speichern';
			return false;
		} finally {
			saving = false;
		}
	}

	async function discardUpdateDraft(): Promise<void> {
		if (!selectedPost || saving) return;
		cancelAutosaveTimer();
		saving = true;
		errorNotice = '';
		const targetPostId = selectedPost.id;
		try {
			const res = await fetch(`/api/posts/${targetPostId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ draft_action: 'discard' })
			});
			if (!res.ok) {
				const errJson = (await res.json().catch(() => null)) as { message?: string } | null;
				throw new Error(errJson?.message || 'Änderungsentwurf konnte nicht verworfen werden.');
			}
			const out = (await res.json()) as {
				post: Post;
				gitSync?: GitSyncResult;
				gitSyncStatus?: GitSyncStatus;
			};
			posts = posts.map((p) => (p.id === out.post.id ? out.post : p));
			if (out.gitSyncStatus) gitSyncStatus = out.gitSyncStatus;
			clearLocalDraft(targetPostId);
			if (selectedId === targetPostId) {
				loadPostIntoEditor(out.post, false, false);
				collabResetNonce++;
				statusNotice = `Änderungsentwurf verworfen${formatGitSyncHint(out.gitSync)}`;
			}
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Verwerfen fehlgeschlagen';
		} finally {
			saving = false;
			confirmDiscardDraft = false;
		}
	}

	async function removeOldSlug(oldSlug: string) {
		const target = selectedPost;
		if (!target) return;
		errorNotice = '';
		try {
			const res = await fetch(`/api/posts/${target.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					old_slugs: (target.old_slugs ?? []).filter((s) => s !== oldSlug),
					direct: true
				})
			});
			if (!res.ok) throw new Error('Weiterleitung konnte nicht entfernt werden');
			const out = (await res.json()) as {
				post: Post;
				gitSync?: GitSyncResult;
				gitSyncStatus?: GitSyncStatus;
			};
			posts = posts.map((p) => (p.id === out.post.id ? out.post : p));
			if (out.gitSyncStatus) gitSyncStatus = out.gitSyncStatus;
			statusNotice = `Weiterleitung von ${oldSlug} entfernt${formatGitSyncHint(out.gitSync)}`;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Entfernen fehlgeschlagen';
		}
	}

	async function movePostToFolder(postId: number, targetFolderId: number | null) {
		dragOverFolderId = null;
		const existing = posts.find((p) => p.id === postId);
		if (!existing || existing.folder_id === targetFolderId) return;

		errorNotice = '';
		try {
			const res = await fetch(`/api/posts/${postId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ folder_id: targetFolderId, direct: true })
			});
			if (!res.ok) throw new Error('Beitrag konnte nicht verschoben werden');
			const out = (await res.json()) as {
				post: Post;
				gitSync?: GitSyncResult;
				gitSyncStatus?: GitSyncStatus;
			};
			posts = posts.map((p) => (p.id === out.post.id ? out.post : p));
			if (out.gitSyncStatus) gitSyncStatus = out.gitSyncStatus;
			if (selectedId === postId) {
				folderId = out.post.folder_id;
			}
			const targetLabel =
				targetFolderId === null
					? 'Ohne Ordner'
					: buildFolderBreadcrumb(targetFolderId, folders) || 'Ordner';
			statusNotice = `Verschoben nach ${targetLabel}${formatGitSyncHint(out.gitSync)}`;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Verschieben fehlgeschlagen';
		}
	}

	async function moveFolderToParent(sourceFolderId: number, targetParentId: number | null) {
		dragOverFolderId = null;
		const existing = folders.find((f) => f.id === sourceFolderId);
		if (!existing || existing.parent_id === targetParentId || sourceFolderId === targetParentId) return;

		errorNotice = '';
		try {
			const res = await fetch(`/api/folders/${sourceFolderId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ parent_id: targetParentId })
			});
			const out = (await res.json()) as {
				folder?: Folder;
				folders?: Folder[];
				message?: string;
			};
			if (!res.ok || !out.folders) {
				throw new Error(out.message || 'Ordner konnte nicht verschoben werden');
			}
			folders = out.folders;
			if (targetParentId !== null) {
				const next = new Set(expandedFolderIds);
				next.add(targetParentId);
				expandedFolderIds = next;
			}
			statusNotice = `Ordner „${existing.name}“ verschoben`;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Verschieben fehlgeschlagen';
		}
	}

	async function removeCurrentPost() {
		if (!selectedPost) return;
		saving = true;
		errorNotice = '';
		try {
			const res = await fetch(`/api/posts/${selectedPost.id}`, { method: 'DELETE' });
			if (!res.ok) throw new Error('Löschen fehlgeschlagen');
			const out = (await res.json()) as { gitSyncStatus?: GitSyncStatus };
			if (out.gitSyncStatus) gitSyncStatus = out.gitSyncStatus;
			clearLocalDraft(selectedPost.id);
			const remaining = posts.filter((p) => p.id !== selectedPost.id);
			posts = remaining;
			loadPostIntoEditor(remaining[0] ?? null);
			statusNotice = 'Beitrag gelöscht';
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Fehler beim Löschen';
		} finally {
			saving = false;
			confirmDelete = false;
		}
	}

	async function uploadImageFile(file: File): Promise<{ url: string; filename: string } | null> {
		uploading = true;
		errorNotice = '';
		try {
			const form = new FormData();
			form.append('file', file);
			const res = await fetch('/api/uploads', { method: 'POST', body: form });
			if (!res.ok) {
				const err = await res.json().catch(() => ({ message: 'Upload fehlgeschlagen' }));
				throw new Error(err.message || 'Upload fehlgeschlagen');
			}
			const out = (await res.json()) as { url: string; filename: string };
			statusNotice = `Bild hochgeladen (${out.filename})`;
			return out;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Bild-Upload fehlgeschlagen';
			return null;
		} finally {
			uploading = false;
		}
	}

	async function uploadCoverImage(file: File) {
		const out = await uploadImageFile(file);
		if (!out) return;
		coverImage = out.url;
		syncCollabMeta('coverImage', out.url);
		markLocalEdit();
		statusNotice = `Titelbild gesetzt (${out.filename})`;
	}

	async function uploadTemplateDownload(file: File) {
		uploading = true;
		errorNotice = '';
		try {
			const form = new FormData();
			form.append('file', file);
			form.append('kind', 'download');
			const res = await fetch('/api/uploads', { method: 'POST', body: form });
			if (!res.ok) {
				const err = await res.json().catch(() => ({ message: 'Upload fehlgeschlagen' }));
				throw new Error(err.message || 'Upload fehlgeschlagen');
			}
			const out = (await res.json()) as { url: string; filename: string };
			contentMeta = { ...contentMeta, download: out.url };
			markLocalEdit();
			statusNotice = `Vorlagendatei hochgeladen (${out.filename})`;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Download-Upload fehlgeschlagen';
		} finally {
			uploading = false;
		}
	}

	async function uploadRawInlineImage(file: File) {
		const out = await uploadImageFile(file);
		if (!out) return;
		const alt = out.filename.replace(/\.[^.]+$/, '');
		insertRawMarkdownSnippet(`\n![${alt}](${out.url})\n`);
	}

	function insertRawMarkdownSnippet(snippet: string) {
		const el = rawTextareaEl;
		if (!el) {
			onRawBodyInput(bodyMd + snippet);
			return;
		}
		const start = el.selectionStart;
		const end = el.selectionEnd;
		onRawBodyInput(bodyMd.slice(0, start) + snippet + bodyMd.slice(end));
	}

	const coverDrawingMeta = $derived(coverImage ? (drawingUploads[coverImage] ?? null) : null);

	function registerDrawingSnapshotMeta(snapshot: DrawSnapshotResponse) {
		drawingUploads = {
			...drawingUploads,
			[snapshot.url]: {
				id: snapshot.id,
				url: snapshot.url,
				filename: snapshot.filename,
				source_kind: 'draw_snapshot',
				draw_drawing_id: snapshot.drawingId,
				draw_drawing_name: snapshot.drawingName,
				draw_space: snapshot.drawingSpace,
				draw_exported_at: snapshot.exportedAt,
				draw_crop: snapshot.crop ?? null
			}
		};
	}

	function applyDrawingSnapshot(target: DrawFlowTarget, snapshot: DrawSnapshotResponse) {
		registerDrawingSnapshotMeta(snapshot);
		brokenDrawMeta = null;
		errorNotice = '';

		const cropLabel = snapshot.crop ? 'Ausschnitt' : 'Drawing-Snapshot';
		if (target.kind === 'editor-insert') {
			if (editorMode === 'editor' && notionEditorRef) {
				notionEditorRef.insertImage({ src: snapshot.url, alt: snapshot.drawingName });
			} else {
				insertRawMarkdownSnippet(`\n![${snapshot.drawingName}](${snapshot.url})\n`);
			}
			statusNotice = `${cropLabel} eingefügt (${snapshot.drawingName})`;
		} else if (target.kind === 'raw-insert') {
			insertRawMarkdownSnippet(`\n![${snapshot.drawingName}](${snapshot.url})\n`);
			statusNotice = `${cropLabel} eingefügt (${snapshot.drawingName})`;
		} else if (target.kind === 'cover-insert') {
			coverImage = snapshot.url;
			syncCollabMeta('coverImage', snapshot.url);
			if (!coverCaption.trim()) {
				coverCaption = snapshot.drawingName;
				syncCollabMeta('coverCaption', snapshot.drawingName);
			}
			markLocalEdit();
			statusNotice = snapshot.crop
				? `Drawing-Ausschnitt als Titelbild gesetzt (${snapshot.drawingName})`
				: `Drawing als Titelbild gesetzt (${snapshot.drawingName})`;
		} else if (target.kind === 'editor-replace') {
			const replacedInEditor = notionEditorRef
				? notionEditorRef.replaceImageSrc(target.oldUrl, {
						src: snapshot.url,
						alt: snapshot.drawingName
					})
				: false;
			if (!replacedInEditor && bodyMd.includes(target.oldUrl)) {
				onRawBodyInput(bodyMd.split(target.oldUrl).join(snapshot.url));
			}
			markLocalEdit();
			statusNotice = `${cropLabel} aktualisiert (${snapshot.drawingName})`;
		} else if (target.kind === 'cover-replace') {
			coverImage = snapshot.url;
			syncCollabMeta('coverImage', snapshot.url);
			markLocalEdit();
			statusNotice = snapshot.crop
				? `Titelbild-Ausschnitt aktualisiert (${snapshot.drawingName})`
				: `Titelbild-Snapshot aktualisiert (${snapshot.drawingName})`;
		}

		drawPickerTarget = null;
		drawCropSession = null;
		drawEmbedSession = null;
	}

	function openDrawCropFromPicker(drawing: DrawDrawingItem) {
		const target = drawPickerTarget ?? { kind: 'editor-insert' as const };
		drawPickerTarget = null;
		drawCropSession = {
			drawingId: drawing.id,
			drawingName: drawing.name,
			drawingSpace: drawing.space,
			initialCrop: null,
			target,
			fromPicker: true
		};
	}

	function openDrawCropForExisting(
		meta: DrawUploadMetaClient,
		kind: 'editor-replace' | 'cover-replace'
	) {
		if (!meta.draw_drawing_id) return;
		brokenDrawMeta = null;
		drawCropSession = {
			drawingId: meta.draw_drawing_id,
			drawingName: meta.draw_drawing_name || 'Drawing',
			drawingSpace: meta.draw_space || 'private',
			initialCrop: meta.draw_crop ?? null,
			target: { kind, oldUrl: meta.url, uploadId: meta.id },
			fromPicker: false
		};
	}

	function openDrawEmbedForNewOrPick(drawing: DrawDrawingItem) {
		const target = drawPickerTarget ?? { kind: 'editor-insert' as const };
		drawPickerTarget = null;
		drawEmbedSession = {
			drawingId: drawing.id,
			drawingName: drawing.name,
			drawingSpace: drawing.space,
			activeCrop: null,
			target
		};
	}

	function openDrawEmbedForExisting(
		meta: DrawUploadMetaClient,
		kind: 'editor-replace' | 'cover-replace'
	) {
		if (!meta.draw_drawing_id) return;
		brokenDrawMeta = null;
		drawEmbedSession = {
			drawingId: meta.draw_drawing_id,
			drawingName: meta.draw_drawing_name || 'Drawing',
			drawingSpace: meta.draw_space || 'private',
			activeCrop: meta.draw_crop ?? null,
			target: { kind, oldUrl: meta.url, uploadId: meta.id }
		};
	}

	async function refreshDrawingSnapshot(
		meta: DrawUploadMetaClient,
		kind: 'editor-replace' | 'cover-replace'
	) {
		if (!meta.draw_drawing_id) return;
		refreshingDrawUrl = meta.url;
		errorNotice = '';
		brokenDrawMeta = null;
		try {
			const res = await fetch(
				`/api/draw/drawings/${encodeURIComponent(meta.draw_drawing_id)}/snapshot`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ crop: meta.draw_crop ?? null })
				}
			);
			const body = (await res.json().catch(() => ({}))) as DrawSnapshotResponse & {
				error?: string;
				message?: string;
			};
			if (!res.ok) {
				const msg = body.message || 'Drawing-Snapshot konnte nicht aktualisiert werden.';
				if (res.status === 404 || body.error === 'not_found') {
					brokenDrawMeta = { meta, message: msg };
				}
				errorNotice = msg;
				return;
			}
			applyDrawingSnapshot({ kind, oldUrl: meta.url, uploadId: meta.id }, body);
		} catch {
			errorNotice = 'Verbindung zu Draw fehlgeschlagen.';
		} finally {
			refreshingDrawUrl = null;
		}
	}

	async function unlinkDrawingSnapshot(meta: DrawUploadMetaClient) {
		errorNotice = '';
		try {
			const res = await fetch(`/api/uploads/${encodeURIComponent(meta.id)}/unlink`, {
				method: 'POST'
			});
			if (!res.ok) {
				throw new Error('Verknüpfung konnte nicht gelöst werden.');
			}
			drawingUploads = {
				...drawingUploads,
				[meta.url]: {
					...meta,
					draw_drawing_id: null,
					draw_drawing_name: null,
					draw_space: null,
					draw_exported_at: null,
					draw_crop: null
				}
			};
			if (brokenDrawMeta?.meta.id === meta.id) {
				brokenDrawMeta = null;
			}
			drawCropSession = null;
			drawEmbedSession = null;
			statusNotice = 'Verknüpfung zu Draw gelöst (Snapshot bleibt erhalten)';
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Fehler beim Lösen der Verknüpfung';
		}
	}

	function drawTargetLabel(target: DrawFlowTarget): string {
		if (target.kind === 'cover-insert') return 'Als Titelbild einfügen';
		if (target.kind === 'cover-replace') return 'Titelbild aktualisieren';
		if (target.kind === 'editor-replace') return 'Snapshot aktualisieren';
		return 'In Beitrag einfügen';
	}

	function drawEmbedConfirmLabel(target: DrawFlowTarget): string {
		if (target.kind === 'cover-insert') return 'Als Titelbild übernehmen';
		if (target.kind === 'cover-replace' || target.kind === 'editor-replace') {
			return 'Snapshot aktualisieren';
		}
		return 'In Beitrag übernehmen';
	}

	// Folder CRUD handlers
	function toggleFolderExpanded(id: number) {
		const next = new Set(expandedFolderIds);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		expandedFolderIds = next;
	}

	async function submitNewFolder(parentId: number | null) {
		const name = (parentId === null ? newRootFolderName : newChildFolderName).trim();
		if (!name) return;
		errorNotice = '';
		try {
			const res = await fetch('/api/folders', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name, parent_id: parentId })
			});
			if (!res.ok) {
				const err = await res.json().catch(() => ({ message: 'Ordner konnte nicht angelegt werden' }));
				throw new Error(err.message || 'Ordner konnte nicht angelegt werden');
			}
			const out = (await res.json()) as { folder: Folder; folders: Folder[] };
			folders = out.folders;
			const nextExpanded = new Set(expandedFolderIds);
			if (parentId !== null) nextExpanded.add(parentId);
			nextExpanded.add(out.folder.id);
			expandedFolderIds = nextExpanded;
			selectedFolderId = out.folder.id;
			creatingRootFolder = false;
			newRootFolderName = '';
			creatingParentId = null;
			newChildFolderName = '';
			statusNotice = `Ordner „${out.folder.name}“ angelegt`;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Fehler beim Anlegen';
		}
	}

	async function submitRenameFolder(id: number) {
		const name = renameFolderDraft.trim();
		if (!name) return;
		errorNotice = '';
		try {
			const res = await fetch(`/api/folders/${id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name })
			});
			if (!res.ok) {
				const err = await res.json().catch(() => ({ message: 'Umbenennen fehlgeschlagen' }));
				throw new Error(err.message || 'Umbenennen fehlgeschlagen');
			}
			const out = (await res.json()) as { folder: Folder; folders: Folder[] };
			folders = out.folders;
			editingFolderId = null;
			renameFolderDraft = '';
			statusNotice = `Ordner umbenannt in „${out.folder.name}“`;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Umbenennen fehlgeschlagen';
		}
	}

	async function confirmDeleteFolder() {
		if (!pendingDeleteFolder) return;
		const target = pendingDeleteFolder;
		errorNotice = '';
		try {
			const res = await fetch(`/api/folders/${target.id}`, { method: 'DELETE' });
			if (!res.ok) throw new Error('Ordner konnte nicht gelöscht werden');
			const out = (await res.json()) as { folders: Folder[]; posts: Post[] };
			folders = out.folders;
			posts = out.posts;
			if (selectedFolderId === target.id) {
				selectedFolderId = 'all';
			}
			if (selectedPost) {
				const refreshed = out.posts.find((p) => p.id === selectedPost.id);
				if (refreshed) folderId = refreshed.folder_id;
			}
			pendingDeleteFolder = null;
			statusNotice = `Ordner „${target.name}“ entfernt (Beiträge bleiben erhalten)`;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Löschen fehlgeschlagen';
		}
	}

	async function triggerFullGitSync() {
		syncingGit = true;
		syncingGitDirection = 'push';
		errorNotice = '';
		try {
			const res = await fetch('/api/git-sync', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ direction: 'push' })
			});
			if (!res.ok) throw new Error('Git-Push fehlgeschlagen');
			const out = (await res.json()) as {
				configured: boolean;
				syncedCount: number;
				unchangedCount: number;
				deletedCount: number;
				errors: string[];
				status: GitSyncStatus;
			};
			gitSyncStatus = out.status;
			if (!out.configured) {
				statusNotice = 'Git-Sync ist nicht konfiguriert';
			} else if (out.errors.length > 0) {
				errorNotice = out.errors[0];
			} else {
				statusNotice = `Git-Push: ${out.syncedCount} aktualisiert, ${out.unchangedCount} unverändert`;
			}
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Git-Push fehlgeschlagen';
		} finally {
			syncingGit = false;
			syncingGitDirection = null;
		}
	}

	async function triggerGitPull() {
		syncingGit = true;
		syncingGitDirection = 'pull';
		errorNotice = '';
		try {
			const res = await fetch('/api/git-sync', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ direction: 'pull' })
			});
			if (!res.ok) throw new Error('Git-Pull fehlgeschlagen');
			const out = (await res.json()) as {
				configured: boolean;
				createdCount: number;
				updatedCount: number;
				unchangedCount: number;
				deletedCount: number;
				errors: string[];
				warnings?: string[];
				status: GitSyncStatus;
				posts: Post[];
				folders: Folder[];
				topics?: TopicRecord[];
				sectionSettings?: SectionSettingRecord[];
				templates?: CmsTemplateRecord[];
			};
			gitSyncStatus = out.status;
			if (out.posts) posts = out.posts;
			if (out.folders) folders = out.folders;
			if (out.topics) configuredTopics = out.topics;
			if (out.sectionSettings) sectionSettings = out.sectionSettings;
			if (out.templates) templates = out.templates;

			let keptDirty = false;
			if (selectedId !== null) {
				const refreshed = posts.find((p) => p.id === selectedId) ?? null;
				if (refreshed) {
					if (dirty) {
						keptDirty = true;
					} else {
						loadPostIntoEditor(refreshed, false, false);
					}
				} else {
					loadPostIntoEditor(posts[0] ?? null, false, true);
				}
			} else if (posts.length > 0) {
				loadPostIntoEditor(posts[0], false, true);
			}

			if (!out.configured) {
				statusNotice = 'Git-Sync ist nicht konfiguriert';
			} else if (out.errors.length > 0) {
				errorNotice = out.errors[0];
			} else {
				const base = `Git-Pull: ${out.createdCount} neu, ${out.updatedCount} aktualisiert, ${out.unchangedCount} unverändert`;
				statusNotice = keptDirty
					? `${base} (ungespeicherter Editor-Stand behalten)`
					: base;
			}
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Git-Pull fehlgeschlagen';
		} finally {
			syncingGit = false;
			syncingGitDirection = null;
		}
	}

	function toggleSidebar() {
		if (typeof window !== 'undefined' && window.innerWidth <= 960) {
			sidebarOpen = !sidebarOpen;
		} else {
			sidebarCollapsed = !sidebarCollapsed;
		}
	}

	function isEditableTarget(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		const tag = target.tagName;
		return (
			tag === 'INPUT' ||
			tag === 'TEXTAREA' ||
			tag === 'SELECT' ||
			target.isContentEditable ||
			Boolean(target.closest('[contenteditable="true"]'))
		);
	}

	function handleKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			publishMenuOpen = false;
			shortcutsOpen = false;
			quickSwitcherOpen = !quickSwitcherOpen;
			return;
		}
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
			e.preventDefault();
			if (!saving && selectedPost) {
				void savePost();
			}
			return;
		}
		if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
			e.preventDefault();
			toggleSidebar();
			return;
		}
		if (e.altKey && !e.ctrlKey && !e.metaKey && selectedPost) {
			const k = e.key.toLowerCase();
			if (k === '1') {
				e.preventDefault();
				switchMode('editor');
				return;
			}
			if (k === '2') {
				e.preventDefault();
				switchMode('markdown');
				return;
			}
			if (k === '3') {
				e.preventDefault();
				switchMode('preview');
				return;
			}
			if (k === 'd') {
				e.preventDefault();
				toggleDetailsPanel();
				return;
			}
			if (k === 'c') {
				e.preventDefault();
				toggleCommentsPanel();
				return;
			}
		}
		if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditableTarget(e.target)) {
			e.preventDefault();
			shortcutsOpen = !shortcutsOpen;
			return;
		}
		if (e.key === 'Escape') {
			if (quickSwitcherOpen) quickSwitcherOpen = false;
			else if (shortcutsOpen) shortcutsOpen = false;
			else if (publishMenuOpen) publishMenuOpen = false;
			else if (pendingDeleteFolder) pendingDeleteFolder = null;
			else if (sidebarOpen) sidebarOpen = false;
			else if (
				(detailsOpen || commentsOpen) &&
				typeof window !== 'undefined' &&
				window.innerWidth <= 1180
			) {
				detailsOpen = false;
				commentsOpen = false;
			}
		}
	}

	function handleBeforeUnload(e: BeforeUnloadEvent) {
		if (localDirty && !saving) {
			e.preventDefault();
			e.returnValue = '';
		}
	}

	function handleRawDrop(e: DragEvent) {
		const file = e.dataTransfer?.files?.[0];
		if (file && file.type.startsWith('image/')) {
			e.preventDefault();
			void uploadRawInlineImage(file);
		}
	}
</script>

<svelte:window bind:innerWidth={viewportWidth} onkeydown={handleKeydown} onbeforeunload={handleBeforeUnload} />

<svelte:head>
	<title>{title ? `${title} — Redaktion` : 'Redaktion'} — nyxta.dev</title>
</svelte:head>

<datalist id="nyxta-topics">
	{#each configuredTopics as t (t.id)}
		<option value={t.name}></option>
	{/each}
</datalist>

<datalist id="nyxta-tags">
	{#each allTagSuggestions as suggestion (suggestion)}
		<option value={suggestion}></option>
	{/each}
</datalist>

<div class="cms-root">
	<div class="sig-rule" aria-hidden="true"></div>
	<div class="cms-shell" class:cms-shell--collapsed={sidebarCollapsed}>
		{#if sidebarOpen}
			<button
				type="button"
				class="drawer-backdrop"
				aria-label="Seitenleiste schließen"
				onclick={() => (sidebarOpen = false)}
			></button>
		{/if}

		{#if detailsOpen || commentsOpen}
			<button
				type="button"
				class="drawer-backdrop drawer-backdrop--inspector"
				aria-label={commentsOpen ? 'Kommentare schließen' : 'Beitragsdetails schließen'}
				onclick={() => {
					detailsOpen = false;
					commentsOpen = false;
				}}
			></button>
		{/if}

		<aside
			class="cms-sidebar"
			class:cms-sidebar--open={sidebarOpen}
			class:cms-sidebar--collapsed={sidebarCollapsed}
			aria-label="Ordner und Beiträge"
		>
			<div class="sb-header">
				<a href="/" class="sb-brand" aria-label="nyxta.dev Startseite">
					<NyxtaLogo size="xs" decorative />
				</a>
				<div class="sb-header-actions">
					<button
						type="button"
						class="sb-new-btn"
						onclick={() => requestCreateNewPost()}
						disabled={saving}
						title="Neuen Eintrag anlegen (mit Vorlage oder leer)"
					>
						<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M8 3.25v9.5M3.25 8h9.5"
								stroke="currentColor"
								stroke-width="1.65"
								stroke-linecap="round"
							/>
						</svg>
						Neu
					</button>
					<button
						type="button"
						class="icon-btn sb-close-mobile"
						aria-label="Seitenleiste schließen"
						onclick={() => (sidebarOpen = false)}
					>
						<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M4 4l8 8M12 4l-8 8"
								stroke="currentColor"
								stroke-width="1.6"
								stroke-linecap="round"
							/>
						</svg>
					</button>
				</div>
			</div>

			<nav class="sb-workspace-nav" aria-label="Redaktionsbereiche">
				<a href="/cms" class="sb-ws-link sb-ws-link--active" aria-current="page">
					<span>Redaktion</span>
				</a>
				<a href="/cms/analytics" class="sb-ws-link" title="Blog-Statistiken und Aufrufe pro Artikel öffnen">
					<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M2.5 13.5h11M4.25 11V8M8 11V4.5M11.75 11V6.5"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
						/>
					</svg>
					<span>Statistik</span>
					{#if articleStatsStatus === 'ready'}
						<span class="sb-ws-badge tabular" title="Artikel-Aufrufe in den letzten 7 Tagen">
							{formatCompactViews(totalLast7dViews)} / 7T
						</span>
					{/if}
				</a>
			</nav>

			<div class="sb-controls">
				<div class="sb-search-box">
					<svg class="sb-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<circle cx="7.2" cy="7.2" r="4.7" stroke="currentColor" stroke-width="1.5" />
						<path d="M10.8 10.8L13.8 13.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
					</svg>
					<input
						type="search"
						class="sb-search"
						bind:value={searchQuery}
						placeholder="Beiträge suchen …"
						aria-label="Beiträge durchsuchen"
					/>
					{#if searchQuery}
						<button
							type="button"
							class="sb-search-clear"
							aria-label="Suche leeren"
							onclick={() => (searchQuery = '')}
						>
							<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
							</svg>
						</button>
					{:else}
						<button
							type="button"
							class="sb-quick-trigger"
							title="Schnellzugriff öffnen (Strg+K)"
							aria-label="Schnellzugriff öffnen"
							onclick={() => (quickSwitcherOpen = true)}
						>
							<kbd class="kbd">Strg+K</kbd>
						</button>
					{/if}
				</div>

				<div class="filter-tabs" role="group" aria-label="Status filtern">
					<button
						type="button"
						aria-pressed={filter === 'all'}
						class="filter-tab"
						class:filter-tab--active={filter === 'all'}
						onclick={() => (filter = 'all')}
					>
						Alle <span class="tabular filter-count">{counts.all}</span>
					</button>
					<button
						type="button"
						aria-pressed={filter === 'draft'}
						class="filter-tab"
						class:filter-tab--active={filter === 'draft'}
						onclick={() => (filter = 'draft')}
					>
						Entwürfe <span class="tabular filter-count">{counts.draft}</span>
					</button>
					<button
						type="button"
						aria-pressed={filter === 'published'}
						class="filter-tab"
						class:filter-tab--active={filter === 'published'}
						onclick={() => (filter = 'published')}
					>
						Live <span class="tabular filter-count">{counts.published}</span>
					</button>
				</div>

				<div class="sb-type-filter-row">
					<label class="sr-only" for="sb-type-filter">Inhaltstyp filtern</label>
					<select id="sb-type-filter" class="sb-type-select" bind:value={typeFilter}>
						<option value="all">Alle Inhaltstypen ({posts.length})</option>
						{#each CONTENT_TYPES as t (t)}
							{@const tCount = posts.filter((p) => p.type === t).length}
							<option value={t}>{SECTION_CONFIGS[t].label} ({tCount})</option>
						{/each}
					</select>
					<label class="sr-only" for="sb-post-sort">Sortierung</label>
					<select
						id="sb-post-sort"
						class="sb-sort-select"
						bind:value={postSort}
						title="Sortierung wählen"
					>
						<option value="title">A–Z</option>
						<option value="updated">Bearbeitet</option>
						<option value="issue">Ausgabe</option>
					</select>
				</div>
			</div>

			<div class="sb-scroll">
				<section class="sb-group sb-group--explorer" aria-label="Dateiexplorer">
					<div class="sb-group-head">
						<button
							type="button"
							class="sb-group-toggle"
							aria-expanded={foldersOpen}
							onclick={() => (foldersOpen = !foldersOpen)}
						>
							<svg
								width="12"
								height="12"
								viewBox="0 0 12 12"
								fill="none"
								class="sb-chevron"
								class:sb-chevron--open={foldersOpen}
								aria-hidden="true"
							>
								<path
									d="M4.5 2.5L8 6l-3.5 3.5"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
							</svg>
							<span>Dateiexplorer</span>
						</button>
						<div class="ex-head-actions">
							<button
								type="button"
								class="sb-group-action"
								aria-label="Alle Ordner ein- oder ausklappen"
								title={expandedFolderIds.size > 0 ? 'Alle einklappen' : 'Alle ausklappen'}
								onclick={() => {
									if (expandedFolderIds.size > 0) expandedFolderIds = new Set();
									else expandedFolderIds = new Set(folders.map((f) => f.id));
								}}
							>
								<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
									<path d="M4 6l4-3 4 3M4 10l4 3 4-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
								</svg>
							</button>
							<button
								type="button"
								class="sb-group-action"
								aria-label="Neuen Ordner anlegen"
								title="Neuen Ordner anlegen"
								onclick={() => {
									foldersOpen = true;
									creatingRootFolder = !creatingRootFolder;
									creatingParentId = null;
									newRootFolderName = '';
								}}
							>
								<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
									<path d="M2 4.5a1 1 0 0 1 1-1h3l1.2 1.2H13a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-7.2Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
									<path d="M8 6.8v3.8M6.1 8.7h3.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
								</svg>
							</button>
						</div>
					</div>

					{#if foldersOpen}
						{#if creatingRootFolder}
							<form
								class="folder-create-form"
								onsubmit={(e) => {
									e.preventDefault();
									void submitNewFolder(null);
								}}
							>
								<input
									type="text"
									class="folder-create-input"
									use:autofocus
									bind:value={newRootFolderName}
									onkeydown={(e) => {
										if (e.key === 'Escape') creatingRootFolder = false;
									}}
									placeholder="Ordnername …"
									aria-label="Neuer Ordnername"
								/>
								<button type="submit" class="ft-mini-btn ft-mini-btn--ok" aria-label="Anlegen">
									<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
										<path d="M3.5 8.5l3 3 6-6.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
									</svg>
								</button>
								<button
									type="button"
									class="ft-mini-btn"
									aria-label="Abbrechen"
									onclick={() => (creatingRootFolder = false)}
								>
									<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
										<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
									</svg>
								</button>
							</form>
						{/if}

						{#if pendingDeleteFolder}
							<div class="folder-delete-confirm" role="alert">
								<p>Ordner „{pendingDeleteFolder.name}“ löschen? Einträge bleiben erhalten.</p>
								<div class="folder-delete-btns">
									<button type="button" class="mini-btn mini-btn--danger" onclick={confirmDeleteFolder}>
										Löschen
									</button>
									<button
										type="button"
										class="mini-btn"
										onclick={() => (pendingDeleteFolder = null)}
									>
										Abbrechen
									</button>
								</div>
							</div>
						{/if}

						{#if explorerPosts.length === 0 && hasActiveExplorerFilter}
							<div class="post-list-empty">
								<p class="post-list-empty-text">Keine Treffer für die aktive Filterung.</p>
								<div class="post-list-empty-actions">
									<button type="button" class="mini-btn" onclick={resetListFilters}>
										Filter zurücksetzen
									</button>
									<button
										type="button"
										class="mini-btn mini-btn--primary"
										onclick={() => requestCreateNewPost()}
										disabled={saving}
									>
										Neu anlegen
									</button>
								</div>
							</div>
						{:else}
							<ul class="folder-tree" aria-label="Dateiexplorer-Baum">
								<CmsExplorerTree
									nodes={folderTree}
									{postsByFolder}
									selectedPostId={selectedId}
									{selectedFolderId}
									expandedIds={expandedFolderIds}
									forceExpand={hasActiveExplorerFilter}
									{dragOverFolderId}
									{editingFolderId}
									{creatingParentId}
									renameDraft={renameFolderDraft}
									newChildName={newChildFolderName}
									onSelectFolder={(id) => (selectedFolderId = id)}
									onSelectPost={(post) => void requestSelectPost(post)}
									onToggleExpand={toggleFolderExpanded}
									onCreatePostInFolder={(fid) => requestCreateNewPost(fid)}
									onStartCreateChild={(parentId) => {
										creatingRootFolder = false;
										editingFolderId = null;
										creatingParentId = parentId;
										newChildFolderName = '';
										const next = new Set(expandedFolderIds);
										next.add(parentId);
										expandedFolderIds = next;
									}}
									onSubmitCreateChild={(parentId) => void submitNewFolder(parentId)}
									onCancelCreateChild={() => {
										creatingParentId = null;
										newChildFolderName = '';
									}}
									onStartRename={(id, currentName) => {
										creatingParentId = null;
										creatingRootFolder = false;
										editingFolderId = id;
										renameFolderDraft = currentName;
									}}
									onSubmitRename={(id) => void submitRenameFolder(id)}
									onCancelRename={() => {
										editingFolderId = null;
										renameFolderDraft = '';
									}}
									onDeleteFolder={(id, name) => {
										pendingDeleteFolder = { id, name };
									}}
									onDropPost={(postId, targetId) => void movePostToFolder(postId, targetId)}
									onDropFolder={(srcId, targetId) => void moveFolderToParent(srcId, targetId)}
									onDragOverFolder={(targetId) => (dragOverFolderId = targetId)}
									onDragLeaveFolder={() => (dragOverFolderId = null)}
									onRenameDraftChange={(v) => (renameFolderDraft = v)}
									onNewChildNameChange={(v) => (newChildFolderName = v)}
									{articleStatsById}
								/>

								<li class="ex-root-group">
									<div
										class="ft-special ex-unfiled-head"
										class:ft-special--active={selectedFolderId === 'unfiled'}
										class:ft-special--drop={dragOverFolderId === 'unfiled'}
										role="button"
										tabindex="0"
										onclick={() => (selectedFolderId = 'unfiled')}
										onkeydown={(e) => {
											if (e.key === 'Enter' || e.key === ' ') {
												e.preventDefault();
												selectedFolderId = 'unfiled';
											}
										}}
										ondragover={(e) => {
											const types = e.dataTransfer?.types;
											if (
												types?.includes('application/x-nyxta-post-id') ||
												types?.includes('application/x-nyxta-folder-id')
											) {
												e.preventDefault();
												dragOverFolderId = 'unfiled';
											}
										}}
										ondragleave={() => (dragOverFolderId = null)}
										ondrop={(e) => {
											const postRaw = e.dataTransfer?.getData('application/x-nyxta-post-id');
											if (postRaw) {
												e.preventDefault();
												const pid = Number.parseInt(postRaw, 10);
												if (Number.isFinite(pid)) void movePostToFolder(pid, null);
												return;
											}
											const folderRaw = e.dataTransfer?.getData('application/x-nyxta-folder-id');
											if (folderRaw) {
												e.preventDefault();
												const fid = Number.parseInt(folderRaw, 10);
												if (Number.isFinite(fid)) void moveFolderToParent(fid, null);
											}
										}}
									>
										<span class="ft-special-left">
											<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
												<path d="M2.5 5.5h11v7a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-7Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
												<path d="M2.5 5.5L4.3 3h7.4l1.8 2.5" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
											</svg>
											<span>Ohne Ordner</span>
										</span>
										<span class="tabular ft-special-count">{unfiledExplorerPosts.length}</span>
									</div>

									{#if unfiledExplorerPosts.length > 0}
										<ul class="ex-unfiled-list">
											{#each unfiledExplorerPosts as post (post.id)}
												{@const postHasDraft = hasUpdateDraft(post)}
												{@const displayTitle = (postHasDraft ? post.draft_revision.title : post.title) || 'Ohne Titel'}
												{@const stat = articleStatsById[post.id]}
												<li>
													<button
														type="button"
														class="ex-root-file"
														class:ex-root-file--active={post.id === selectedId}
														aria-current={post.id === selectedId ? 'true' : undefined}
														draggable="true"
														ondragstart={(e) => {
															e.dataTransfer?.setData('application/x-nyxta-post-id', String(post.id));
															if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
														}}
														ondragend={() => (dragOverFolderId = null)}
														onclick={() => void requestSelectPost(post)}
													>
														<span
															class="ex-root-badge ex-root-badge--{post.type} mono"
															title={SECTION_CONFIGS[post.type].singular}
														>
															{SECTION_SHORT_CODES[post.type]}
														</span>
														<span class="ex-root-title" title={displayTitle}>
															{displayTitle}
														</span>
														{#if stat && (post.status === 'published' || stat.totalViews > 0)}
															<span
																class="ex-root-views tabular"
																class:ex-root-views--active={stat.last7dViews > 0}
																title="{statsNumberFmt.format(stat.totalViews)} Aufrufe gesamt · {statsNumberFmt.format(stat.last7dViews)} in den letzten 7 Tagen (Vorwoche: {statsNumberFmt.format(stat.prev7dViews)})"
															>
																{formatCompactViews(stat.totalViews)}
															</span>
														{/if}
														<span
															class="row-dot"
															class:row-dot--live={post.status === 'published' && !postHasDraft}
															class:row-dot--update={postHasDraft}
															class:row-dot--draft={post.status !== 'published'}
															title={postHasDraft
																? 'Veröffentlicht (mit Änderungsentwurf)'
																: statusLabel(post.status)}
															aria-hidden="true"
														></span>
													</button>
												</li>
											{/each}
										</ul>
									{/if}
								</li>
							</ul>
						{/if}
					{/if}
				</section>
			</div>

			<div class="sb-bottom">
				<div class="sb-config-strip" aria-label="Redaktions-Einstellungen">
					<button
						type="button"
						class="sb-cfg-btn"
						onclick={() => (sectionsModalOpen = true)}
						title="Sichtbarkeit der Bereiche in Navbar & Blog steuern"
					>
						<span>Bereiche</span>
						<span class="tabular sb-cfg-badge">{visibleSectionCount}/{CONTENT_TYPES.length}</span>
					</button>
					<button
						type="button"
						class="sb-cfg-btn"
						onclick={() => (templatesModalOpen = true)}
						title="Vorlagen für Use Cases, Regeln & Beiträge verwalten"
					>
						<span>Vorlagen</span>
						<span class="tabular sb-cfg-badge">{templates.length}</span>
					</button>
					<button
						type="button"
						class="sb-cfg-btn"
						onclick={() => (topicsModalOpen = true)}
						title="Fachgebiete (Themen) verwalten"
					>
						<span>Themen</span>
						<span class="tabular sb-cfg-badge">{configuredTopics.length}</span>
					</button>
					<button
						type="button"
						class="sb-cfg-btn"
						onclick={() => (tokensModalOpen = true)}
						title="Zugriffstokens für Claude und andere MCP-Clients verwalten"
					>
						<span>Konnektor-Tokens</span>
					</button>
					<button
						type="button"
						class="sb-cfg-btn"
						onclick={() => void openSiteCheck('all')}
						title="Alle Inhalte gegen die gemeinsamen Regeln prüfen"
					>
						<span>Website prüfen</span>
					</button>
				</div>
				<div class="git-strip" aria-label="Git-Synchronisation">
					<button
						type="button"
						class="git-status-btn"
						aria-expanded={gitInfoOpen}
						onclick={() => (gitInfoOpen = !gitInfoOpen)}
						title={gitSyncStatus.repo || 'Git-Sync Status'}
					>
						<span
							class="git-dot"
							class:git-dot--ok={gitSyncStatus.configured && !gitSyncStatus.lastError}
							class:git-dot--warn={!gitSyncStatus.configured}
							class:git-dot--err={Boolean(gitSyncStatus.lastError)}
						></span>
						<span class="git-label">
							{#if !gitSyncStatus.configured}
								Git-Sync (Token fehlt)
							{:else if gitSyncStatus.lastError}
								Git-Sync (Fehler)
							{:else}
								Git-Sync
							{/if}
						</span>
					</button>

					{#if gitSyncStatus.configured}
						<div class="git-actions">
							<button
								type="button"
								class="git-btn"
								title="Beiträge aus GitHub ins CMS laden"
								onclick={triggerGitPull}
								disabled={syncingGit}
							>
								<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
									<path d="M8 2.5v9M4.5 8.5L8 12l3.5-3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
								</svg>
								{syncingGitDirection === 'pull' ? 'Lädt …' : 'Pull'}
							</button>
							<button
								type="button"
								class="git-btn"
								title="Alle CMS-Beiträge nach GitHub schreiben"
								onclick={triggerFullGitSync}
								disabled={syncingGit}
							>
								<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
									<path d="M8 13.5v-9M4.5 7.5L8 4l3.5 3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
								</svg>
								{syncingGitDirection === 'push' ? 'Sendet …' : 'Push'}
							</button>
						</div>
					{/if}
				</div>

				{#if gitInfoOpen}
					<div class="git-detail">
						<div class="git-detail-repo">{gitSyncStatus.repo || 'Kein Ziel-Repository'}</div>
						{#if gitSyncStatus.lastSyncAt || gitSyncStatus.webhookConfigured}
							<div class="git-detail-meta tabular">
								{#if gitSyncStatus.lastSyncAt}
									<span>
										Stand {formatSyncTime(gitSyncStatus.lastSyncAt)}{gitSyncStatus.lastDirection === 'pull'
											? ' (Pull)'
											: gitSyncStatus.lastDirection === 'push'
												? ' (Push)'
												: ''}
									</span>
								{/if}
								{#if gitSyncStatus.webhookConfigured}
									<span>Webhook aktiv</span>
								{/if}
							</div>
						{/if}
						{#if gitSyncStatus.lastError}
							<p class="git-detail-err" role="alert">{gitSyncStatus.lastError}</p>
						{/if}
					</div>
				{/if}

				<div class="sb-footer">
					<div class="sb-user">
						<span class="sb-avatar" aria-hidden="true">
							{authorInitials(data.session.author_name)}
						</span>
						<span class="sb-user-name" title={data.session.author_name}>
							{data.session.author_name}
						</span>
					</div>
					<div class="sb-footer-tools">
						<button
							type="button"
							class="icon-btn"
							aria-label="Tastaturkürzel anzeigen"
							title="Tastaturkürzel (?)"
							onclick={() => (shortcutsOpen = true)}
						>
							<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<circle cx="8" cy="8" r="5.75" stroke="currentColor" stroke-width="1.4" />
								<path d="M6.4 6.3a1.7 1.7 0 0 1 3.2.7c0 1-1.3 1.3-1.6 2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
								<circle cx="8" cy="11.3" r="0.75" fill="currentColor" />
							</svg>
						</button>
						<button
							type="button"
							class="icon-btn"
							aria-pressed={dark}
							aria-label={dark ? 'Hellen Modus aktivieren' : 'Dunklen Modus aktivieren'}
							title={dark ? 'Heller Modus' : 'Dunkler Modus'}
							onclick={toggleTheme}
						>
							{#if dark}
								<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
									<circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="1.5" />
									<path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M12.4 3.6l-1.05 1.05M4.65 11.35L3.6 12.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
								</svg>
							{:else}
								<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
									<path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
								</svg>
							{/if}
						</button>

						<a href="/" class="icon-btn" title="Blog öffnen" aria-label="Zum Blog">
							<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path d="M9.5 2.5h4v4M13.5 2.5L7.5 8.5M6.5 4h-3a1 1 0 0 0-1 1v7.5a1 1 0 0 0 1 1H11a1 1 0 0 0 1-1v-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
							</svg>
						</a>

						<form method="POST" action="/cms/auth/logout">
							<button type="submit" class="icon-btn icon-btn--danger" title="Abmelden" aria-label="Abmelden">
								<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
									<path d="M6 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H6M10.5 11l3-3-3-3M13.5 8H6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
								</svg>
							</button>
						</form>
					</div>
				</div>
			</div>
		</aside>

		<main id="main-content" class="cms-workspace" aria-label="Redaktions-Editor">
			<h1 class="sr-only">Redaktion</h1>
			{#if selectedPost}
				<header class="toolbar">
					<div class="tb-document">
						<button
							type="button"
							class="icon-btn tb-sidebar-toggle"
							aria-expanded={(viewportWidth ?? 0) <= 960 ? sidebarOpen : !sidebarCollapsed}
							aria-label="Seitenleiste ein- oder ausblenden"
							title="Seitenleiste umschalten (Strg+\)"
							onclick={toggleSidebar}
						>
							<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.4" />
								<path d="M6 2.5v11" stroke="currentColor" stroke-width="1.4" />
							</svg>
						</button>

						<div class="tb-info">
							<span
								class="status-pill"
								class:status-pill--live={selectedPost.status === 'published' && !hasPendingUpdateDraft && !dirty}
								class:status-pill--update={selectedPost.status === 'published' && (hasPendingUpdateDraft || dirty)}
								class:status-pill--draft={selectedPost.status !== 'published'}
							>
								<span class="status-pill-dot" aria-hidden="true"></span>
								{#if selectedPost.status === 'published' && (hasPendingUpdateDraft || dirty)}
									Live · Entwurf
								{:else}
									{statusLabel(selectedPost.status)}
								{/if}
							</span>

							<div class="tb-status-live" role="status" aria-live="polite" aria-atomic="true">
								{#if briefNotice}
									<span class="notice-muted">{briefNotice}</span>
								{:else if saving}
									<span class="notice-muted">Speichert …</span>
								{:else if dirty}
									<span class="notice-dirty">Ungespeichert</span>
								{:else if statusNotice}
									<span class="notice-muted">{statusNotice}</span>
								{:else if lastSavedAt}
									<span class="notice-muted tabular">Gespeichert<span class="saved-time"> · {formatSyncTime(lastSavedAt)}</span></span>
								{/if}
							</div>
						</div>

						{#if otherCollabPeers.length > 0 || collabStatus === 'connected' || collabStatus === 'reconnecting'}
							<div
								class="collab-presence"
								role={otherCollabPeers.length > 0 ? 'group' : 'status'}
								aria-label={otherCollabPeers.length > 0
									? `Live mit ${otherCollabPeers.map((p) => p.name).join(', ')}`
									: collabStatus === 'reconnecting'
										? 'Verbindung wird wiederhergestellt'
										: 'Live-Synchronisation aktiv'}
							>
								{#if otherCollabPeers.length > 0}
									{#each otherCollabPeers as peer (peer.clientId)}
										<button
											type="button"
											class="collab-peer-pill"
											aria-label="Zur Position von {peer.name} springen"
											title="Zur Position von {peer.name} springen"
											onclick={() => void jumpToPeer(peer)}
										>
											<span
												class="collab-peer-dot"
												style="background-color: {peer.color};"
												aria-hidden="true"
											></span>
											<span class="collab-peer-name">{peer.name}</span>
										</button>
									{/each}
								{:else if collabStatus === 'reconnecting'}
									<span class="collab-state-pill collab-state-pill--warn">Verbindet …</span>
								{:else}
									<span class="collab-state-pill" title="Echtzeit-Synchronisation aktiv">
										<span class="collab-live-dot" aria-hidden="true"></span>
										Verbunden
									</span>
								{/if}
							</div>
						{/if}

						{#if selectedPost.status === 'published'}
							<a
								href={selectedLiveUrl}
								target="_blank"
								rel="noopener noreferrer"
								class="tb-btn tb-view"
								aria-label="Ansehen"
								title="Aktuell veröffentlichte Version in neuem Tab öffnen"
							>
								<span class="tb-btn-label">Ansehen</span>
								<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
									<path d="M9.5 2.5h4v4M13.5 2.5L7.5 8.5M6.5 4h-3a1 1 0 0 0-1 1v7.5a1 1 0 0 0 1 1H11a1 1 0 0 0 1-1v-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
								</svg>
							</a>
						{/if}
						<button
							type="button"
							class="tb-btn tb-save"
							onclick={() => savePost()}
							disabled={saving || !dirty}
							aria-label={saving ? 'Speichert …' : 'Entwurf speichern'}
							title="Entwurf speichern (Strg+S)"
						>
							<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path d="M2.5 2.5h8l3 3v8h-11zM5 2.5v4h5v-4M5 13.5v-4h6v4" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
							</svg>
							<span class="tb-btn-label">{saving ? 'Speichert …' : selectedPost.status === 'published' ? 'Entwurf speichern' : 'Speichern'}</span>
						</button>
						{#if selectedPost.status === 'published'}
							{#if hasPendingUpdateDraft || dirty}
								<div class="publish-anchor">
									<button
										type="button"
										class="tb-btn tb-btn--primary"
										aria-expanded={publishMenuOpen}
										aria-haspopup="dialog"
										onclick={() => (publishMenuOpen = !publishMenuOpen)}
										disabled={saving}
									>
										<span class="publish-long">Änderungen veröffentlichen</span>
										<span class="publish-short">Veröffentlichen</span>
									</button>

									{#if publishMenuOpen}
										<div
											class="publish-popover"
											role="dialog"
											aria-label="Änderungen vor Veröffentlichung prüfen"
										>
											<div class="pub-head">
												<span class="pub-title">Änderungen veröffentlichen</span>
												<span class="pub-url">{SECTION_CONFIGS[contentType].path}/{effectiveSlug || '…'}</span>
											</div>
											<ul class="pub-checks">
												<li class="pub-check" class:pub-check--ok={publishReadiness.hasTitle && !publishReadiness.titleHint} class:pub-check--warn={!publishReadiness.hasTitle || publishReadiness.titleHint}>
													<span class="pub-mark" aria-hidden="true">{publishReadiness.hasTitle && !publishReadiness.titleHint ? '✓' : '!'}</span>
													<span>{!publishReadiness.hasTitle ? 'Titel fehlt oder ist noch „Neuer Entwurf“' : publishReadiness.titleHint ? `Titel: ${publishReadiness.titleHint}` : 'Titel gesetzt'}</span>
												</li>
												<li class="pub-check" class:pub-check--ok={publishReadiness.hasExcerpt && !publishReadiness.excerptHint} class:pub-check--warn={!publishReadiness.hasExcerpt || publishReadiness.excerptHint}>
													<span class="pub-mark" aria-hidden="true">{publishReadiness.hasExcerpt && !publishReadiness.excerptHint ? '✓' : '!'}</span>
													<span>{!publishReadiness.hasExcerpt ? 'Kurzbeschreibung für Startseite & RSS fehlt' : publishReadiness.excerptHint ? `Kurzbeschreibung: ${publishReadiness.excerptHint}` : 'Kurzbeschreibung vorhanden'}</span>
												</li>
												<li class="pub-check" class:pub-check--ok={publishReadiness.hasBody} class:pub-check--err={!publishReadiness.hasBody}>
													<span class="pub-mark" aria-hidden="true">{publishReadiness.hasBody ? '✓' : '×'}</span>
													<span>{publishReadiness.hasBody ? `Artikeltext (${wordCount} Wörter)` : 'Artikeltext ist leer'}</span>
												</li>
												<li class="pub-check" class:pub-check--ok={publishReadiness.slugOk} class:pub-check--err={!publishReadiness.slugOk}>
													<span class="pub-mark" aria-hidden="true">{publishReadiness.slugOk ? '✓' : '×'}</span>
													<span>{publishReadiness.slugOk ? 'URL-Slug gültig' : 'URL-Slug ungültig'}</span>
												</li>
												{#if !publishReadiness.noOpenComments}
													<li class="pub-check pub-check--warn">
														<span class="pub-mark" aria-hidden="true">!</span>
														<span>{openCommentCount} {openCommentCount === 1 ? 'offener Kommentar' : 'offene Kommentare'}</span>
														<button
															type="button"
															class="pub-fix-btn"
															onclick={() => {
																publishMenuOpen = false;
																commentsOpen = true;
																detailsOpen = false;
															}}
														>
															Prüfen
														</button>
													</li>
												{/if}
											</ul>
											<div class="pub-actions">
												<button
													type="button"
													class="mini-btn mini-btn--primary"
													disabled={!publishReadiness.canPublish || saving}
													onclick={() => void savePost('published', { publishDraft: true })}
												>
													{saving ? 'Veröffentlicht …' : 'Jetzt live schalten'}
												</button>
												<button
													type="button"
													class="mini-btn"
													onclick={() => (publishMenuOpen = false)}
												>
													Abbrechen
												</button>
											</div>
										</div>
									{/if}
								</div>
							{/if}
						{:else}
							<div class="publish-anchor">
								<button
									type="button"
									class="tb-btn tb-btn--primary"
									aria-expanded={publishMenuOpen}
									aria-haspopup="dialog"
									onclick={() => (publishMenuOpen = !publishMenuOpen)}
									disabled={saving}
								>
									Veröffentlichen
								</button>

								{#if publishMenuOpen}
									<div
										class="publish-popover"
										role="dialog"
										aria-label="Vor Veröffentlichung prüfen"
									>
										<div class="pub-head">
											<span class="pub-title">Vor Veröffentlichung prüfen</span>
											<span class="pub-url">{SECTION_CONFIGS[contentType].path}/{effectiveSlug || '…'}</span>
										</div>
										<ul class="pub-checks">
											<li class="pub-check" class:pub-check--ok={publishReadiness.hasTitle && !publishReadiness.titleHint} class:pub-check--warn={!publishReadiness.hasTitle || publishReadiness.titleHint}>
												<span class="pub-mark" aria-hidden="true">{publishReadiness.hasTitle && !publishReadiness.titleHint ? '✓' : '!'}</span>
												<span>{!publishReadiness.hasTitle ? 'Titel fehlt oder ist noch „Neuer Entwurf“' : publishReadiness.titleHint ? `Titel: ${publishReadiness.titleHint}` : 'Titel gesetzt'}</span>
											</li>
											<li class="pub-check" class:pub-check--ok={publishReadiness.hasExcerpt && !publishReadiness.excerptHint} class:pub-check--warn={!publishReadiness.hasExcerpt || publishReadiness.excerptHint}>
												<span class="pub-mark" aria-hidden="true">{publishReadiness.hasExcerpt && !publishReadiness.excerptHint ? '✓' : '!'}</span>
												<span>{!publishReadiness.hasExcerpt ? 'Kurzbeschreibung für Startseite & RSS fehlt' : publishReadiness.excerptHint ? `Kurzbeschreibung: ${publishReadiness.excerptHint}` : 'Kurzbeschreibung vorhanden'}</span>
											</li>
											<li class="pub-check" class:pub-check--ok={publishReadiness.hasBody} class:pub-check--err={!publishReadiness.hasBody}>
												<span class="pub-mark" aria-hidden="true">{publishReadiness.hasBody ? '✓' : '×'}</span>
												<span>{publishReadiness.hasBody ? `Artikeltext (${wordCount} Wörter)` : 'Artikeltext ist leer'}</span>
											</li>
											<li class="pub-check" class:pub-check--ok={publishReadiness.slugOk && !publishReadiness.slugIsPlaceholder} class:pub-check--warn={publishReadiness.slugIsPlaceholder} class:pub-check--err={!publishReadiness.slugOk}>
												<span class="pub-mark" aria-hidden="true">{publishReadiness.slugIsPlaceholder ? '!' : publishReadiness.slugOk ? '✓' : '×'}</span>
												<span>{publishReadiness.slugIsPlaceholder ? 'URL-Slug ist noch ein Platzhalter' : publishReadiness.slugOk ? 'URL-Slug gültig' : 'URL-Slug ungültig'}</span>
												{#if !publishReadiness.slugOk || publishReadiness.slugIsPlaceholder}
													<button
														type="button"
														class="pub-fix-btn"
														onclick={() => {
															publishMenuOpen = false;
															detailsOpen = true;
															commentsOpen = false;
														}}
													>
														Details
													</button>
												{/if}
											</li>
											{#if !publishReadiness.noOpenComments}
												<li class="pub-check pub-check--warn">
													<span class="pub-mark" aria-hidden="true">!</span>
													<span>{openCommentCount} {openCommentCount === 1 ? 'offener Kommentar' : 'offene Kommentare'}</span>
													<button
														type="button"
														class="pub-fix-btn"
														onclick={() => {
															publishMenuOpen = false;
															commentsOpen = true;
															detailsOpen = false;
														}}
													>
														Prüfen
													</button>
												</li>
											{/if}
										</ul>
										<div class="pub-actions">
											<button
												type="button"
												class="mini-btn mini-btn--primary"
												disabled={!publishReadiness.canPublish || saving}
												onclick={() => void savePost('published')}
											>
												{saving ? 'Veröffentlicht …' : 'Jetzt veröffentlichen'}
											</button>
											<button
												type="button"
												class="mini-btn"
												onclick={() => (publishMenuOpen = false)}
											>
												Abbrechen
											</button>
										</div>
									</div>
								{/if}
							</div>
						{/if}
					</div>
					<div class="tb-tools">
						<div class="mode-toggle" role="group" aria-label="Editor-Modus">
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={editorMode === 'editor'}
								aria-pressed={editorMode === 'editor'}
								title="Visueller Editor (Alt+1)"
								onclick={() => switchMode('editor')}
							>
								Editor
							</button>
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={editorMode === 'markdown'}
								aria-pressed={editorMode === 'markdown'}
								title="Markdown-Quelltext (Alt+2)"
								onclick={() => switchMode('markdown')}
							>
								Markdown
							</button>
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={editorMode === 'preview'}
								aria-pressed={editorMode === 'preview'}
								title="Live-Vorschau (Alt+3)"
								onclick={() => switchMode('preview')}
							>
								Vorschau
							</button>
						</div>

						<button
							type="button"
							class="tb-btn"
							aria-label={spellcheckRunning ? 'KI-Prüfung läuft' : 'KI-Prüfung'}
							class:tb-btn--active={spellcheckRunning}
							disabled={!spellcheckStatus.configured || spellcheckRunning || !bodyMd.trim()}
							onclick={() => void runAiSpellcheck()}
							title={spellcheckStatus.configured
								? `KI-Prüfung für Rechtschreibung & Grammatik starten (${spellcheckStatus.model})`
								: 'KI-Prüfung nicht konfiguriert (OPENROUTER_API_KEY fehlt)'}
						>
							<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path
									d="M2.5 11.5L5.2 4h.6l2.7 7.5M3.4 9.2h4.2M9.5 11.5l1.6 1.6 3.2-3.6"
									stroke="currentColor"
									stroke-width="1.35"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
							</svg>
							<span class="tb-btn-label">{spellcheckRunning ? 'Prüft …' : 'KI-Prüfung'}</span>
						</button>

						{#if claudeEnabled}
							<button
								bind:this={glossarySearchBtn}
								type="button"
								class="tb-btn tb-glossary"
								aria-label="Fachbegriffe finden"
								disabled={!bodyMd.trim()}
								onclick={openGlossarySearch}
								title="Claude sucht im Beitrag nach Fachbegriffen, die im Glossar fehlen"
							>
								<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
									<path
										d="M8 4.2C6.8 3.2 5 2.8 2.5 2.8v9.4c2.5 0 4.3.4 5.5 1.4 1.2-1 3-1.4 5.5-1.4V2.8c-2.5 0-4.3.4-5.5 1.4Zm0 0v9.4"
										stroke="currentColor"
										stroke-width="1.35"
										stroke-linejoin="round"
									/>
								</svg>
								<span class="tb-btn-label">Fachbegriffe finden</span>
							</button>
						{/if}

						<button
							type="button"
							class="tb-btn"
							class:tb-btn--active={commentsOpen}
							aria-label={openCommentCount ? `Kommentare (${openCommentCount} offen)` : 'Kommentare'}
							aria-expanded={commentsOpen}
							onclick={toggleCommentsPanel}
							title="Interne Redaktionskommentare öffnen oder schließen"
						>
							<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path
									d="M2.5 3.5h11a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H6.5L3 14.5V12H2.5a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z"
									stroke="currentColor"
									stroke-width="1.35"
									stroke-linejoin="round"
								/>
							</svg>
							<span class="tb-btn-label">Kommentare</span>
							{#if openCommentCount > 0}
								<span class="comments-count-badge" aria-label="{openCommentCount} offene Kommentare">
									{openCommentCount}
								</span>
							{/if}
						</button>

						<button
							type="button"
							class="tb-btn"
							class:tb-btn--active={detailsOpen}
							aria-label="Details"
							aria-expanded={detailsOpen}
							onclick={toggleDetailsPanel}
							title="Beitragsdetails öffnen oder schließen"
						>
							<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.4" />
								<path d="M10 2.5v11" stroke="currentColor" stroke-width="1.4" />
							</svg>
							<span class="tb-btn-label">Details</span>
							{#if detailsHasWarning}
								<span class="details-warn-dot" aria-label="Hinweis in Details"></span>
							{/if}
						</button>
					</div>
				</header>

				{#if errorNotice}
					<div class="guard-banner guard-banner--danger" role="alert">
						<span>{errorNotice}</span>
						<div class="guard-actions">
							<button
								type="button"
								class="mini-btn"
								onclick={() => (errorNotice = '')}
							>
								Schließen
							</button>
						</div>
					</div>
				{/if}

				{#if hasMentionInText(bodyMd)}
					<div class="guard-banner guard-banner--danger" role="status">
						<span>
							Im Text steht noch eine Anweisung an Claude. Bitte vor dem Veröffentlichen entfernen.
						</span>
					</div>
				{/if}

				{#if selectedPost.status === 'published' && hasPendingUpdateDraft}
					<div class="guard-banner guard-banner--info" role="status">
						<span>
							Du bearbeitest einen Entwurf. Die veröffentlichte Version bleibt unverändert.
						</span>
						<div class="guard-actions">
							<a
								href="{selectedLiveUrl}?preview=draft"
								target="_blank"
								rel="noopener noreferrer"
								class="mini-btn"
							>
								Entwurf ansehen
							</a>
							{#if confirmDiscardDraft}
								<button
									type="button"
									class="mini-btn mini-btn--danger"
									disabled={saving}
									onclick={() => void discardUpdateDraft()}
								>
									Verwerfen bestätigen
								</button>
								<button
									type="button"
									class="mini-btn"
									onclick={() => (confirmDiscardDraft = false)}
								>
									Abbrechen
								</button>
							{:else}
								<button
									type="button"
									class="mini-btn"
									disabled={saving}
									onclick={() => {
										confirmDiscardDraft = true;
										confirmUnpublish = false;
										confirmDelete = false;
									}}
								>
									Änderungen verwerfen
								</button>
							{/if}
						</div>
					</div>
				{/if}

				{#if restorableDraft}
					<div class="guard-banner guard-banner--info" role="status">
						<span>Ein neuerer lokaler Entwurf wurde gefunden.</span>
						<div class="guard-actions">
							<button
								type="button"
								class="mini-btn mini-btn--primary"
								onclick={restoreLocalDraft}
							>
								Wiederherstellen
							</button>
							<button type="button" class="mini-btn" onclick={dismissLocalDraft}>
								Verwerfen
							</button>
						</div>
					</div>
				{/if}

				{#if brokenDrawMeta}
					<div class="guard-banner" role="alert">
						<span>{brokenDrawMeta.message}</span>
						<div class="guard-actions">
							<button
								type="button"
								class="mini-btn mini-btn--danger"
								onclick={() => brokenDrawMeta && void unlinkDrawingSnapshot(brokenDrawMeta.meta)}
							>
								Verknüpfung lösen
							</button>
							<button
								type="button"
								class="mini-btn"
								onclick={() => (brokenDrawMeta = null)}
							>
								Schließen
							</button>
						</div>
					</div>
				{/if}

				<div class="workspace-body">
					<div class="canvas-scroll" bind:clientWidth={canvasWidth}>
						<div class="doc-sheet">
							{#if editorMode !== 'preview'}
								<div class="doc-meta-bar">
									<div class="doc-meta-chips">
										<label class="meta-chip" title="Ordner wählen">
											<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
												<path d="M1.75 3.75A1 1 0 0 1 2.75 2.75h3.5l1.5 1.5h5.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-10.5a1 1 0 0 1-1-1v-8.5Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
											</svg>
											<span class="sr-only">Ordner</span>
											<select
												class="meta-chip-select"
												value={folderId === null ? '' : String(folderId)}
												onchange={(e) => {
													const raw = e.currentTarget.value;
													const next = raw ? Number.parseInt(raw, 10) : null;
													folderId = next;
													syncCollabMeta('folderId', next);
													markLocalEdit();
												}}
											>
												<option value="">Ohne Ordner</option>
												{#each folderOptions as opt (opt.id)}
													<option value={String(opt.id)}>{opt.label}</option>
												{/each}
											</select>
										</label>

										<span class="meta-sep" aria-hidden="true">/</span>

										<label class="meta-chip" title="Thema setzen">
											<span class="sr-only">Thema</span>
											<input
												type="text"
												class="meta-chip-input"
												value={topic}
												oninput={(e) => {
													const val = e.currentTarget.value;
													topic = val;
													syncCollabMeta('topic', val);
													markLocalEdit();
												}}
												list="nyxta-topics"
												placeholder="Thema …"
											/>
										</label>

										{#if !coverImage}
											<button
												type="button"
												class="meta-chip meta-chip--action"
												onclick={openCoverDetails}
											>
												+ Titelbild
											</button>
										{/if}
									</div>

									<div class="doc-stats tabular">
										{#if selectedPost.status === 'published' && articleStatsStatus === 'ready' && selectedArticleStats}
											<a
												href="/cms/analytics?q={encodeURIComponent(selectedPost.slug)}"
												class="doc-views-pill"
												title="Aufrufe gesamt / letzte 7 Tage (Vorwoche: {statsNumberFmt.format(selectedArticleStats.prev7dViews)}) — in der Statistik öffnen"
											>
												<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
													<path
														d="M2.5 13.5h11M4.25 11V8M8 11V4.5M11.75 11V6.5"
														stroke="currentColor"
														stroke-width="1.5"
														stroke-linecap="round"
													/>
												</svg>
												<span>
													<strong>{statsNumberFmt.format(selectedArticleStats.totalViews)}</strong> gesamt
												</span>
												<span class="doc-views-sep" aria-hidden="true">·</span>
												<span>
													<strong>{statsNumberFmt.format(selectedArticleStats.last7dViews)}</strong> / 7T
												</span>
												{#if selectedArticleTrend}
													<span class="doc-views-trend doc-views-trend--{selectedArticleTrend.tone}">
														{selectedArticleTrend.text}
													</span>
												{/if}
											</a>
											<span class="doc-stats-dot" aria-hidden="true">·</span>
										{/if}
										<span>{wordCount} Wörter, {readingMinutes} Min.</span>
									</div>
								</div>

								<div class="doc-tags-row" aria-label="Tags">
									{#each tags as tag (tag)}
										<span class="doc-tag-chip">
											<span>{tag}</span>
											<button
												type="button"
												class="doc-tag-remove"
												aria-label="Tag {tag} entfernen"
												onclick={() => setTagsValue(tags.filter((t) => t !== tag))}
											>
												×
											</button>
										</span>
									{/each}
									{#if tags.length < MAX_TAGS_PER_POST}
										<input
											type="text"
											class="doc-tag-input"
											bind:value={inlineTagDraft}
											list="nyxta-tags"
											placeholder={tags.length === 0 ? '+ Tag (z. B. ISMS, SIEM, SOC) …' : '+ Tag …'}
											aria-label="Tag hinzufügen"
											onkeydown={(e) => {
												if (e.key === 'Enter' || e.key === ',') {
													e.preventDefault();
													commitInlineTagDraft();
												} else if (e.key === 'Backspace' && !inlineTagDraft && tags.length > 0) {
													setTagsValue(tags.slice(0, -1));
												}
											}}
											onblur={commitInlineTagDraft}
										/>
									{/if}
								</div>

								<textarea
									bind:this={titleTextareaEl}
									class="title-input"
									rows="1"
									value={title}
									oninput={(e) => onTitleInput(e.currentTarget.value)}
									placeholder="Titel des Beitrags"
									aria-label="Beitragstitel"
								></textarea>

								<textarea
									bind:this={excerptTextareaEl}
									class="excerpt-input"
									rows="1"
									value={excerpt}
									oninput={(e) => setExcerptValue(e.currentTarget.value)}
									placeholder="Kurzbeschreibung für Startseite und RSS …"
									aria-label="Kurzbeschreibung"
								></textarea>

								{#if coverImage}
									<figure class="sheet-cover">
										<CoverImage
											src={coverImage}
											alt={coverCaption || title || 'Titelbild'}
											drawing={Boolean(coverDrawingMeta)}
											compact
										/>
										<figcaption>
											<span>{coverCaption}</span>
											<button type="button" class="sheet-cover-edit" onclick={openCoverDetails}>
												Titelbild bearbeiten
											</button>
										</figcaption>
									</figure>
								{/if}

								{#if editorMode === 'markdown'}
									<div
										class="raw-pane"
										ondragover={(e) => e.preventDefault()}
										ondrop={handleRawDrop}
										role="region"
										aria-label="Markdown-Quelltext"
									>
										<div class="raw-head">
											<span class="raw-head-title">Markdown-Quelltext</span>
											<div class="raw-head-actions">
												<input
													bind:this={rawFileInput}
													type="file"
													accept="image/png,image/jpeg,image/webp,image/gif"
													hidden
													onchange={(e) => {
														const f = e.currentTarget.files?.[0];
														if (f) void uploadRawInlineImage(f);
														e.currentTarget.value = '';
													}}
												/>
												<button
													type="button"
													class="raw-action-btn"
													onclick={() => void copyRawMarkdown()}
												>
													{copiedRawMd ? 'Kopiert' : 'Kopieren'}
												</button>
												<button
													type="button"
													class="raw-action-btn"
													onclick={() => rawFileInput?.click()}
													disabled={uploading}
												>
													{uploading ? 'Lädt …' : 'Bild einfügen'}
												</button>
												{#if drawStatus.configured}
													<button
														type="button"
														class="raw-action-btn raw-action-btn--draw"
														onclick={() => (drawPickerTarget = { kind: 'raw-insert' })}
													>
														Drawing
													</button>
												{/if}
											</div>
										</div>
										<textarea
											bind:this={rawTextareaEl}
											class="body-textarea"
											value={bodyMd}
											oninput={(e) => onRawBodyInput(e.currentTarget.value)}
											placeholder="Markdown schreiben oder Bilder hineinziehen …"
											aria-label="Artikelinhalt in Markdown"
										></textarea>
									</div>
								{/if}
							{/if}

							<div class="editor-mode-wrap" hidden={editorMode !== 'editor'}>
								{#key collabSession}
									<NotionEditor
										bind:this={notionEditorRef}
										value={bodyMd}
										docKey={selectedPost.id}
										{uploading}
										drawEnabled={drawStatus.configured}
										{drawingUploads}
										refreshingUrl={refreshingDrawUrl}
										collabDoc={collabSession?.ydoc ?? null}
										collabProvider={collabSession}
										{collabUser}
										collabReady={collabSession ? collabSynced || collabFallbackReady : true}
										comments={postComments}
										{activeCommentId}
										{pendingCommentQuote}
										onEditorReady={() => {
											collabEditorReady = true;
										}}
										onchange={onBodyChange}
										onUploadImage={uploadImageFile}
										onOpenDrawPicker={() => (drawPickerTarget = { kind: 'editor-insert' })}
										onEditDrawing={(meta) => openDrawEmbedForExisting(meta, 'editor-replace')}
										onCropDrawing={(meta) => openDrawCropForExisting(meta, 'editor-replace')}
										onRefreshDrawing={(meta) => void refreshDrawingSnapshot(meta, 'editor-replace')}
										onUnlinkDrawing={(meta) => void unlinkDrawingSnapshot(meta)}
										onRequestComment={openCommentsForQuote}
										onCreateTask={claudeEnabled
											? (quote, instruction) =>
													createComment(quote, `${CLAUDE_MENTION} ${instruction}`, undefined, false)
											: undefined}
										onRequestGlossary={(term) => (glossaryTerm = term)}
										onSelectComment={selectCommentFromEditor}
										spellingEnabled={data.spellingEnabled}
										onResolveComment={(id) => void toggleResolveComment(id, true)}
										onNotice={(message) => (statusNotice = message)}
									/>
								{/key}
							</div>

							{#if editorMode === 'preview'}
								<div class="preview-view" aria-label="Live-Vorschau">
									<div class="preview-meta">
										<span class="tabular preview-issue">
											{selectedPost.issue_number
												? `Ausgabe ${formatIssueNumber(selectedPost.issue_number)}`
												: 'Entwurf'}
										</span>
										<span aria-hidden="true">·</span>
										<span class="topic-tag">{topic || 'Notizen'}</span>
										{#each tags as tag (tag)}
											<span class="preview-tag-chip">{tag}</span>
										{/each}
										<span class="preview-badge">Vorschau</span>
									</div>
									<h1 class="preview-title">{title || 'Ohne Titel'}</h1>
									{#if excerpt}
										<p class="preview-deck">{excerpt}</p>
									{/if}
									{#if coverImage}
										<figure class="preview-cover">
											<CoverImage src={coverImage} alt={coverCaption || title} drawing={Boolean(coverDrawingMeta)} />
											{#if coverCaption}
												<figcaption>{coverCaption}</figcaption>
											{/if}
										</figure>
									{/if}
									{#if previewError}
										<p class="notice-err" role="alert">{previewError}</p>
									{:else if previewLoading}
										<div class="preview-skeleton" aria-label="Vorschau wird geladen">
											<span class="skel-line skel-line--w80"></span>
											<span class="skel-line skel-line--w95"></span>
											<span class="skel-line skel-line--w70"></span>
										</div>
									{:else}
										<div class="prose" bind:this={previewProseEl}>
											{@html previewHtml}
										</div>
									{/if}
								</div>
							{/if}
						</div>
					</div>

					{#if detailsOpen}
						<CmsDetailsInspector
							bind:this={detailsInspector}
							post={selectedPost}
							currentTitle={title}
							{excerpt}
							{knownSlugs}
							onExcerptChange={setExcerptValue}
							{slug}
							{slugValid}
							{publishedSlugChanged}
							{folderId}
							{folderOptions}
							{topic}
							{configuredTopics}
							{tags}
							tagSuggestions={allTagSuggestions}
							metadataSuggestions={metadataSuggestions[selectedPost.id] ?? null}
							suggestingMetadata={suggestingMetadataIds.includes(selectedPost.id)}
							metadataNotice={metadataNotices[selectedPost.id] ?? ''}
							onSuggestMetadata={spellcheckStatus.configured
								? () => void suggestMetadata()
								: undefined}
							onMetadataSuggestionsChange={(next) => {
								if (selectedId) metadataSuggestions = { ...metadataSuggestions, [selectedId]: next };
							}}
							{contentType}
							{contentStatus}
							{reviewedAt}
							{reviewInterval}
							{license}
							{related}
							{sources}
							{aiAssist}
							meta={contentMeta}
							{coverImage}
							{coverCaption}
							{coverDrawingMeta}
							drawConfigured={drawStatus.configured}
							{refreshingDrawUrl}
							{uploading}
							{saving}
							{confirmDelete}
							{confirmUnpublish}
							{confirmDiscardDraft}
							articleStats={selectedArticleStats}
							{articleStatsStatus}
							onRefreshArticleStats={() => void loadArticleStats(true)}
							onClose={() => (detailsOpen = false)}
							onOpenTopicsManager={() => (topicsModalOpen = true)}
							onSlugChange={(v) => {
								slug = v;
								slugTouched = true;
								syncCollabMeta('slug', v);
								markLocalEdit();
							}}
							onRemoveOldSlug={(old) => void removeOldSlug(old)}
							onFolderChange={(id) => {
								folderId = id;
								syncCollabMeta('folderId', id);
								markLocalEdit();
							}}
							onTopicChange={(v) => {
								topic = v;
								syncCollabMeta('topic', v);
								markLocalEdit();
							}}
							onTagsChange={setTagsValue}
							onTypeChange={(nextType) => {
								const prevDefault = defaultLicenseForType(contentType);
								contentType = nextType;
								if (!license || license === prevDefault) {
									license = defaultLicenseForType(nextType);
								}
								markLocalEdit();
							}}
							onStatusChange={(nextStatus) => {
								contentStatus = nextStatus;
								markLocalEdit();
							}}
							onReviewedAtChange={(v) => {
								reviewedAt = v;
								markLocalEdit();
							}}
							onReviewIntervalChange={(v) => {
								reviewInterval = v;
								markLocalEdit();
							}}
							onLicenseChange={(v) => {
								license = v;
								markLocalEdit();
							}}
							onRelatedChange={(next) => {
								related = next;
								markLocalEdit();
							}}
							onSourcesChange={(next) => {
								sources = next;
								markLocalEdit();
							}}
							onAiAssistChange={(v) => {
								aiAssist = v;
								markLocalEdit();
							}}
							onMetaChange={(next) => {
								contentMeta = next;
								markLocalEdit();
							}}
							onUploadDownloadFile={(f) => void uploadTemplateDownload(f)}
							onCoverImageChange={(v) => {
								coverImage = v;
								syncCollabMeta('coverImage', v);
								markLocalEdit();
							}}
							onCoverCaptionChange={(v) => {
								coverCaption = v;
								syncCollabMeta('coverCaption', v);
								markLocalEdit();
							}}
							onClearCover={() => {
								coverImage = '';
								coverCaption = '';
								syncCollabMeta('coverImage', '');
								syncCollabMeta('coverCaption', '');
								markLocalEdit();
							}}
							onUploadCoverFile={(f) => void uploadCoverImage(f)}
							onPickCoverFromDraw={() => (drawPickerTarget = { kind: 'cover-insert' })}
							onEditCoverDrawing={(meta) => openDrawEmbedForExisting(meta, 'cover-replace')}
							onCropCoverDrawing={(meta) => openDrawCropForExisting(meta, 'cover-replace')}
							onRefreshCoverDrawing={(meta) => void refreshDrawingSnapshot(meta, 'cover-replace')}
							onUnlinkCoverDrawing={(meta) => void unlinkDrawingSnapshot(meta)}
							onRequestUnpublish={() => {
								confirmUnpublish = true;
								confirmDiscardDraft = false;
								confirmDelete = false;
							}}
							onCancelUnpublish={() => (confirmUnpublish = false)}
							onConfirmUnpublish={() => void savePost('draft')}
							onRequestDiscardDraft={() => {
								confirmDiscardDraft = true;
								confirmUnpublish = false;
								confirmDelete = false;
							}}
							onCancelDiscardDraft={() => (confirmDiscardDraft = false)}
							onConfirmDiscardDraft={() => void discardUpdateDraft()}
							onRequestDelete={() => {
								confirmDelete = true;
								confirmUnpublish = false;
								confirmDiscardDraft = false;
							}}
							onCancelDelete={() => (confirmDelete = false)}
							onConfirmDelete={() => void removeCurrentPost()}
						/>
					{:else if commentsOpen}
						<CmsCommentsPanel
							comments={postComments}
							{activeCommentId}
							pendingQuote={pendingCommentQuote}
							submitting={commentSubmitting}
							composerFocusNonce={commentComposerNonce}
							spellcheckConfigured={spellcheckStatus.configured}
							spellcheckModel={spellcheckStatus.model}
							{spellcheckRunning}
							canRunSpellcheck={Boolean(bodyMd.trim())}
							{applyingSuggestionId}
							{errorNotice}
							onClose={() => (commentsOpen = false)}
							onClearQuote={() => (pendingCommentQuote = '')}
							onCreateComment={createComment}
							onReplyComment={replyToComment}
							onToggleResolve={toggleResolveComment}
							onDeleteComment={removeComment}
							onJumpToQuote={jumpToCommentQuote}
							onRunSpellcheck={runAiSpellcheck}
							onApplySuggestion={applyCommentSuggestion}
							{askingIds}
							{claudeErrors}
							{tasksRunning}
							{tasksNote}
							onAskClaude={claudeEnabled ? askClaude : undefined}
							onRunTasks={claudeEnabled ? runClaudeTasks : undefined}
						/>
					{/if}
				</div>
			{:else}
				<header class="toolbar">
					<div class="tb-document">
						<button
							type="button"
							class="icon-btn tb-sidebar-toggle"
							aria-expanded={(viewportWidth ?? 0) <= 960 ? sidebarOpen : !sidebarCollapsed}
							aria-label="Seitenleiste umschalten"
							onclick={toggleSidebar}
						>
							<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.4" />
								<path d="M6 2.5v11" stroke="currentColor" stroke-width="1.4" />
							</svg>
						</button>
						<span class="notice-muted">Redaktion</span>
					</div>
				</header>
				<div class="cms-empty">
					<svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
						<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
						<path d="M14 3v5h5M9 13h6M9 17h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
					</svg>
					<h2>Kein Beitrag ausgewählt</h2>
					<p>Wähle links einen Entwurf oder starte einen neuen Eintrag.</p>
					<button type="button" class="btn btn--primary" onclick={() => requestCreateNewPost()}>
						Neuen Eintrag anlegen
					</button>
				</div>
			{/if}
		</main>
	</div>
</div>

{#if quickSwitcherOpen}
	<CmsQuickSwitcher
		{posts}
		{folders}
		selectedPostId={selectedId}
		actions={quickActions}
		onSelectPost={(post) => void requestSelectPost(post)}
		onClose={() => (quickSwitcherOpen = false)}
	/>
{/if}

{#if shortcutsOpen}
	<div class="sc-backdrop" role="presentation" onclick={() => (shortcutsOpen = false)}>
		<div
			class="sc-dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby="sc-title"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => {
				if (e.key === 'Escape') shortcutsOpen = false;
			}}
		>
			<header class="sc-head">
				<h2 id="sc-title" class="sc-title">Tastaturkürzel</h2>
				<button
					type="button"
					class="icon-btn"
					aria-label="Schließen"
					onclick={() => (shortcutsOpen = false)}
				>
					<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
					</svg>
				</button>
			</header>
			<div class="sc-body">
				<div class="sc-row"><span>Schnellzugriff (Beiträge &amp; Aktionen)</span><kbd class="kbd">Strg+K</kbd></div>
				<div class="sc-row"><span>Beitrag speichern</span><kbd class="kbd">Strg+S</kbd></div>
				<div class="sc-row"><span>Seitenleiste ein-/ausblenden</span><kbd class="kbd">Strg+\</kbd></div>
				<div class="sc-row"><span>Editor / Markdown / Vorschau</span><span><kbd class="kbd">Alt+1</kbd> <kbd class="kbd">Alt+2</kbd> <kbd class="kbd">Alt+3</kbd></span></div>
				<div class="sc-row"><span>Beitragsdetails umschalten</span><kbd class="kbd">Alt+D</kbd></div>
				<div class="sc-row"><span>Redaktionskommentare umschalten</span><kbd class="kbd">Alt+C</kbd></div>
				<div class="sc-row"><span>Ausgewählten Text kommentieren</span><kbd class="kbd">Strg+Alt+M</kbd></div>
				{#if claudeEnabled}
					<div class="sc-row"><span>KI-Auftrag für die Auswahl oder den Satz davor</span><kbd class="kbd">Strg+Alt+J</kbd></div>
				{/if}
				<div class="sc-row"><span>Ausgewählten Text ins Glossar aufnehmen</span><kbd class="kbd">Strg+Alt+G</kbd></div>
				<div class="sc-row"><span>Block-Menü im Editor</span><kbd class="kbd">/</kbd></div>
			</div>
		</div>
	</div>
{/if}

{#if topicsModalOpen}
	<CmsTopicsModal
		topics={configuredTopics}
		{posts}
		onClose={() => (topicsModalOpen = false)}
		onTopicsUpdated={(nextTopics, nextPosts) => {
			configuredTopics = nextTopics;
			if (nextPosts) {
				posts = nextPosts;
				const current = posts.find((p) => p.id === selectedId);
				if (current) topic = current.topic;
			}
			statusNotice = 'Themen aktualisiert';
		}}
	/>
{/if}

{#if sectionsModalOpen}
	<CmsSectionsModal
		sections={sectionSettings}
		{posts}
		onClose={() => (sectionsModalOpen = false)}
		onSectionsUpdated={(nextSections) => {
			sectionSettings = nextSections;
			statusNotice = 'Bereichs-Sichtbarkeit aktualisiert';
		}}
	/>
{/if}

{#if siteCheckScope}
	<CmsSiteCheckModal
		initialScope={siteCheckScope}
		currentPost={selectedPost}
		canSuggest={spellcheckStatus.configured}
		onOpenPost={(postId, field) => void openFinding(postId, field)}
		onClose={() => (siteCheckScope = null)}
	/>
{/if}

{#if tokensModalOpen}
	<CmsTokensModal onClose={() => (tokensModalOpen = false)} />
{/if}

{#if templatesModalOpen}
	<CmsTemplatesModal
		{templates}
		topics={configuredTopics}
		currentPost={selectedPost}
		onClose={() => (templatesModalOpen = false)}
		onTemplatesUpdated={(nextTemplates) => {
			templates = nextTemplates;
			statusNotice = 'Vorlagen aktualisiert';
		}}
	/>
{/if}

{#if newPostModalState.open}
	<CmsNewPostModal
		{templates}
		{folderOptions}
		initialFolderId={newPostModalState.folderId}
		initialType={newPostModalState.type}
		busy={saving}
		onCreate={(payload) => void createNewPost(payload)}
		onOpenTemplatesManager={() => (templatesModalOpen = true)}
		onClose={() => (newPostModalState = { ...newPostModalState, open: false })}
	/>
{/if}

{#if glossaryTerm !== null}
	<CmsGlossaryModal
		term={glossaryTerm}
		{topic}
		topics={configuredTopics}
		onCreated={addGlossaryDraft}
		onClose={() => (glossaryTerm = null)}
	/>
{/if}

{#if glossarySearch}
	<CmsGlossaryFinderModal
		{...glossarySearch}
		{topic}
		topics={configuredTopics}
		onCreated={addGlossaryDraft}
		onClose={closeGlossarySearch}
	/>
{/if}

{#if drawPickerTarget && drawStatus.configured && drawStatus.publicUrl}
	<DrawPickerModal
		drawPublicUrl={drawStatus.publicUrl}
		targetLabel={drawTargetLabel(drawPickerTarget)}
		onClose={() => (drawPickerTarget = null)}
		onImportSnapshot={(snapshot) => drawPickerTarget && applyDrawingSnapshot(drawPickerTarget, snapshot)}
		onOpenCrop={openDrawCropFromPicker}
		onOpenEmbed={openDrawEmbedForNewOrPick}
	/>
{/if}

{#if drawCropSession && drawStatus.configured && drawStatus.publicUrl}
	<DrawCropModal
		drawingId={drawCropSession.drawingId}
		drawingName={drawCropSession.drawingName}
		drawingSpace={drawCropSession.drawingSpace}
		initialCrop={drawCropSession.initialCrop}
		isCover={drawCropSession.target.kind === 'cover-insert' ||
			drawCropSession.target.kind === 'cover-replace'}
		isReplace={drawCropSession.target.kind === 'editor-replace' ||
			drawCropSession.target.kind === 'cover-replace'}
		onClose={() => (drawCropSession = null)}
		onBack={drawCropSession.fromPicker
			? () => {
					if (!drawCropSession) return;
					drawPickerTarget = drawCropSession.target;
					drawCropSession = null;
				}
			: undefined}
		onEditInDraw={() => {
			if (!drawCropSession) return;
			const session = drawCropSession;
			drawCropSession = null;
			drawEmbedSession = {
				drawingId: session.drawingId,
				drawingName: session.drawingName,
				drawingSpace: session.drawingSpace,
				activeCrop: session.initialCrop,
				target: session.target
			};
		}}
		onSnapshotSaved={(snapshot) =>
			drawCropSession && applyDrawingSnapshot(drawCropSession.target, snapshot)}
	/>
{/if}

{#if drawEmbedSession && drawStatus.configured && drawStatus.publicUrl}
	<DrawEmbedModal
		drawPublicUrl={drawStatus.publicUrl}
		drawingId={drawEmbedSession.drawingId}
		drawingName={drawEmbedSession.drawingName}
		drawingSpace={drawEmbedSession.drawingSpace}
		activeCrop={drawEmbedSession.activeCrop}
		confirmLabel={drawEmbedConfirmLabel(drawEmbedSession.target)}
		canUnlink={drawEmbedSession.target.kind === 'editor-replace' ||
			drawEmbedSession.target.kind === 'cover-replace'}
		onClose={() => (drawEmbedSession = null)}
		onChooseCrop={() => {
			if (!drawEmbedSession) return;
			const session = drawEmbedSession;
			drawEmbedSession = null;
			drawCropSession = {
				drawingId: session.drawingId,
				drawingName: session.drawingName,
				drawingSpace: session.drawingSpace,
				initialCrop: session.activeCrop,
				target: session.target,
				fromPicker: false
			};
		}}
		onSnapshotSaved={(snapshot) =>
			drawEmbedSession && applyDrawingSnapshot(drawEmbedSession.target, snapshot)}
		onUnlink={() => {
			if (!drawEmbedSession) return;
			const target = drawEmbedSession.target;
			if (target.kind === 'editor-replace' || target.kind === 'cover-replace') {
				const meta = drawingUploads[target.oldUrl];
				if (meta) void unlinkDrawingSnapshot(meta);
			}
		}}
	/>
{/if}

<style>
	.cms-root {
		--document-row: 52px;
		--tools-row: 40px;
		height: 100dvh;
		display: flex;
		flex-direction: column;
		background-color: var(--bg-page);
		overflow: hidden;
	}

	.cms-shell {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: 304px minmax(0, 1fr);
		position: relative;
	}

	.cms-shell--collapsed {
		grid-template-columns: 0 minmax(0, 1fr);
	}

	/* Sidebar */
	.cms-sidebar {
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow: hidden;
		background-color: var(--bg-subtle);
		border-right: 1px solid var(--line-hairline);
	}

	.cms-sidebar--collapsed {
		border-right: 0;
		visibility: hidden;
		pointer-events: none;
	}

	.sb-header {
		flex: none;
		height: var(--document-row);
		padding: 0 12px 0 14px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.sb-workspace-nav {
		flex: none;
		display: grid;
		grid-template-columns: auto 1fr;
		align-items: stretch;
		gap: 2px;
		padding: 0 10px;
		height: var(--tools-row);
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	.sb-ws-link {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 0 8px;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-secondary);
		white-space: nowrap;
		transition: color 140ms var(--ease);
	}

	.sb-ws-link:hover {
		color: var(--ink-primary);
	}

	.sb-ws-link--active {
		color: var(--ink-primary);
		font-weight: 600;
	}

	.sb-ws-link--active::after {
		content: '';
		position: absolute;
		left: 8px;
		right: 8px;
		bottom: 0;
		height: 2px;
		background-color: var(--accent);
	}

	.sb-ws-badge {
		margin-left: auto;
		font-size: 11px;
		font-weight: 600;
		color: var(--accent);
		padding: 1px 6px;
		border-radius: var(--radius-xs);
		background-color: var(--accent-soft);
	}

	.sb-brand {
		display: inline-flex;
		align-items: center;
		min-width: 0;
	}

	.sb-header-actions {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.sb-new-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 28px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
		transition:
			background-color 140ms var(--ease),
			border-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.sb-new-btn:hover:not(:disabled) {
		border-color: var(--accent);
		color: var(--accent);
		background-color: var(--accent-soft);
	}

	.sb-new-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.icon-btn.sb-close-mobile {
		display: none;
	}

	.drawer-backdrop {
		display: none;
	}

	.sb-controls {
		flex: none;
		padding: 12px 12px 10px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.sb-search-box {
		position: relative;
		display: flex;
		align-items: center;
	}

	.sb-search-icon {
		position: absolute;
		left: 9px;
		color: var(--ink-muted);
		pointer-events: none;
	}

	.sb-search {
		width: 100%;
		height: 32px;
		padding: 0 60px 0 32px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
		transition: border-color 140ms var(--ease);
	}

	.sb-search::placeholder {
		color: var(--ink-muted);
	}

	.sb-search:hover {
		border-color: var(--ink-secondary);
	}

	.sb-quick-trigger {
		position: absolute;
		right: 4px;
		display: inline-flex;
		align-items: center;
		padding: 0;
		border: 0;
		background: transparent;
		cursor: pointer;
	}

	.sb-quick-trigger:hover :global(.kbd) {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.sb-search-clear {
		position: absolute;
		right: 4px;
		width: 24px;
		height: 24px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.sb-search-clear:hover {
		color: var(--ink-primary);
		background-color: var(--bg-subtle);
	}

	.filter-tabs {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 2px;
		padding: 2px;
		border-radius: var(--radius-sm);
		background-color: var(--bg-raised);
	}

	.filter-tab {
		height: 26px;
		border: 0;
		padding: 0 4px;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12px;
		color: var(--ink-secondary);
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		transition:
			background-color 130ms var(--ease),
			color 130ms var(--ease);
	}

	.filter-tab:hover {
		color: var(--ink-primary);
	}

	.filter-tab--active {
		background-color: var(--bg-page);
		color: var(--ink-primary);
		font-weight: 500;
	}

	.filter-count {
		font-size: 11.5px;
		color: var(--ink-muted);
	}

	/* Unified scrollable sidebar body */
	.sb-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 10px 10px 14px;
		display: flex;
		flex-direction: column;
		gap: 14px;
		scrollbar-width: thin;
		scrollbar-color: var(--line-hairline) transparent;
	}

	.sb-group {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.sb-group-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 2px 4px;
		min-height: 24px;
	}

	.sb-group-toggle {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		border: 0;
		padding: 2px 0;
		background: transparent;
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.sb-group-toggle:hover {
		color: var(--ink-primary);
	}

	.sb-chevron {
		transition: transform 140ms var(--ease);
	}

	.sb-chevron--open {
		transform: rotate(90deg);
	}

	.sb-group-action {
		width: 24px;
		height: 24px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.sb-group-action:hover {
		background-color: var(--bg-raised);
		color: var(--accent);
	}

	.sb-posts-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sb-posts-right {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	.sb-sort-select {
		height: 24px;
		padding: 0 4px;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 11.5px;
		font-weight: 500;
		color: var(--ink-muted);
		cursor: pointer;
		transition:
			border-color 120ms var(--ease),
			color 120ms var(--ease),
			background-color 120ms var(--ease);
	}

	.sb-sort-select:hover {
		border-color: var(--line-hairline);
		background-color: var(--bg-page);
		color: var(--ink-primary);
	}

	.sb-posts-count {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.folder-create-form {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 2px 2px 4px;
	}

	.folder-create-input {
		flex: 1;
		min-width: 0;
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--accent);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12.5px;
		color: var(--ink-primary);
	}

	.ft-mini-btn {
		flex: none;
		width: 28px;
		height: 28px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.ft-mini-btn--ok {
		border-color: var(--accent);
		color: var(--accent);
	}

	.ft-mini-btn--ok:hover {
		background-color: var(--accent-soft);
	}

	.folder-delete-confirm {
		padding: 10px;
		border: 1px solid var(--status-danger);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		display: flex;
		flex-direction: column;
		gap: 8px;
		font-size: 12px;
		color: var(--ink-primary);
	}

	.folder-delete-btns {
		display: flex;
		gap: 6px;
	}

	.mini-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 28px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-primary);
		text-decoration: none;
		cursor: pointer;
	}

	.mini-btn:hover:not(:disabled) {
		background-color: var(--bg-raised);
	}

	.mini-btn--primary {
		border-color: var(--accent);
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.mini-btn--primary:hover:not(:disabled) {
		background-color: var(--accent-hover);
		border-color: var(--accent-hover);
	}

	.mini-btn--danger {
		border-color: var(--status-danger);
		color: var(--status-danger);
	}

	.folder-tree {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.ft-special {
		width: 100%;
		min-height: 32px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 4px 8px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		font-size: 13px;
		color: var(--ink-secondary);
		cursor: pointer;
		text-align: left;
		transition:
			background-color 130ms var(--ease),
			color 130ms var(--ease);
	}

	.ft-special-left {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		min-width: 0;
	}

	.ft-special:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.ft-special--active {
		background-color: var(--bg-page);
		border-color: var(--line-hairline);
		color: var(--ink-primary);
		font-weight: 500;
	}

	.ft-special--active svg {
		color: var(--accent);
	}

	.ft-special--drop {
		background-color: var(--accent-soft);
		border-color: var(--accent);
	}

	.ft-special-count {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.post-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.post-list-empty {
		padding: 16px 8px;
		display: flex;
		flex-direction: column;
		gap: 12px;
		font-size: 12.5px;
		color: var(--ink-muted);
	}

	.post-list-empty-text {
		margin: 0;
		line-height: 1.45;
	}

	.post-list-empty-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.row-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		margin-top: 5px;
		flex: none;
	}

	.row-dot--live {
		background-color: var(--status-live);
	}

	.row-dot--update {
		background-color: var(--accent);
	}

	.row-dot--draft {
		background-color: var(--status-draft);
	}

	/* Compact Sidebar Footer */
	.sb-bottom {
		flex: none;
		border-top: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.sb-type-filter-row {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.sb-type-select {
		flex: 1;
		min-width: 0;
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.ex-head-actions {
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}

	.ex-root-group {
		margin-top: 6px;
		padding-top: 6px;
		border-top: 1px solid var(--line-hairline);
		list-style: none;
	}

	.ex-unfiled-head {
		width: 100%;
	}

	.ex-unfiled-list {
		list-style: none;
		padding: 2px 0 0 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.ex-root-file {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 28px;
		padding: 3px 8px 3px 10px;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12.5px;
		color: var(--ink-secondary);
		text-align: left;
		cursor: pointer;
	}

	.ex-root-file:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.ex-root-file--active {
		background-color: var(--accent-soft);
		color: var(--ink-primary);
		font-weight: 500;
		box-shadow: inset 2px 0 0 var(--accent);
	}

	.ex-root-badge {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 28px;
		height: 17px;
		padding: 0 4px;
		border: 1px solid var(--line-hairline);
		border-radius: 3px;
		background-color: var(--bg-page);
		font-size: 9.5px;
		font-weight: 600;
		color: var(--ink-muted);
	}

	.ex-root-badge--use-case {
		border-color: var(--accent);
		color: var(--accent);
	}

	.ex-root-badge--regel {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.ex-root-title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ex-root-views {
		flex: none;
		font-size: 11px;
		font-weight: 500;
		color: var(--ink-muted);
	}

	.ex-root-views--active {
		color: var(--ink-secondary);
	}

	.sb-config-strip {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 4px 8px;
		padding: 8px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.sb-cfg-btn {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 4px;
		min-height: 28px;
		padding: 4px 8px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.sb-cfg-btn:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.sb-cfg-badge {
		font-size: 11px;
		color: var(--ink-muted);
	}

	.git-strip {
		height: 38px;
		padding: 0 10px 0 12px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.git-status-btn {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		min-width: 0;
		border: 0;
		padding: 4px 0;
		background: transparent;
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.git-status-btn:hover {
		color: var(--ink-primary);
	}

	.git-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		flex: none;
	}

	.git-dot--ok {
		background-color: var(--status-live);
	}

	.git-dot--warn {
		background-color: var(--status-draft);
	}

	.git-dot--err {
		background-color: var(--status-danger);
	}

	.git-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.git-actions {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.git-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		height: 24px;
		padding: 0 7px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
		transition:
			border-color 130ms var(--ease),
			color 130ms var(--ease);
	}

	.git-btn:hover:not(:disabled) {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.git-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.git-detail {
		padding: 8px 12px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.git-detail-repo {
		font-family: var(--font-mono);
		font-size: 11.5px;
		color: var(--ink-secondary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.git-detail-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		font-size: 11.5px;
		color: var(--ink-muted);
	}

	.git-detail-err {
		margin: 4px 0 0;
		font-size: 11.5px;
		line-height: 1.4;
		color: var(--status-danger);
		word-break: break-word;
	}

	.sb-footer {
		height: 44px;
		padding: 0 10px 0 12px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.sb-user {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	.sb-avatar {
		flex: none;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 11px;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.sb-user-name {
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sb-footer-tools {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}

	.icon-btn {
		width: 28px;
		height: 28px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--ink-secondary);
		cursor: pointer;
		transition:
			background-color 130ms var(--ease),
			color 130ms var(--ease);
	}

	.icon-btn:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.icon-btn--danger:hover {
		color: var(--status-danger);
	}

	/* Main Workspace */
	.cms-workspace {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		background-color: var(--bg-page);
	}

	.toolbar {
		container: toolbar / inline-size;
		flex: none;
		background-color: var(--bg-page);
	}

	.tb-document,
	.tb-tools {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: var(--document-row);
		padding-inline: 16px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.tb-tools {
		min-height: var(--tools-row);
		gap: 4px;
	}

	.tb-info {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}

	.status-pill {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		font-weight: 600;
		white-space: nowrap;
	}

	.status-pill-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background-color: currentColor;
	}

	.status-pill--live {
		color: var(--status-live);
	}

	.status-pill--update {
		color: var(--accent);
	}

	.status-pill--draft {
		color: var(--status-draft);
	}

	.tb-status-live {
		min-width: 0;
		max-width: 100%;
		font-size: 12px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.notice-muted {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.notice-dirty {
		font-size: 12px;
		font-weight: 500;
		color: var(--status-draft);
	}

	.notice-err {
		font-size: 12px;
		font-weight: 500;
		color: var(--status-danger);
	}

	.mode-toggle {
		align-self: stretch;
		display: flex;
		gap: 16px;
		margin-right: auto;
	}

	.mode-btn {
		position: relative;
		padding: 0 4px;
		border: 0;
		background: transparent;
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.mode-btn:hover {
		color: var(--ink-primary);
	}

	.mode-btn--active {
		color: var(--accent);
		font-weight: 600;
	}

	.mode-btn--active::after {
		content: '';
		position: absolute;
		inset: auto 0 0;
		height: 2px;
		background-color: currentColor;
	}

	.publish-short,
	.tb-save svg {
		display: none;
	}

	.tb-btn {
		flex: none;
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color 130ms var(--ease),
			border-color 130ms var(--ease),
			color 130ms var(--ease);
	}

	.tb-tools .tb-btn,
	.tb-btn.tb-view {
		padding-inline: 8px;
		background-color: transparent;
		border-color: transparent;
		color: var(--ink-secondary);
	}

	.tb-btn:hover:not(:disabled) {
		background-color: var(--bg-subtle);
		border-color: var(--line-control);
	}

	.tb-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.tb-tools .tb-btn--active {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.tb-btn--active:hover:not(:disabled) {
		border-color: var(--accent);
		background-color: var(--accent-soft);
	}

	.tb-btn--primary {
		border-color: var(--accent);
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.tb-btn--primary:hover:not(:disabled) {
		border-color: var(--accent-hover);
		background-color: var(--accent-hover);
	}

	.details-warn-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background-color: var(--status-draft);
	}

	.comments-count-badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 18px;
		height: 18px;
		padding: 0 5px;
		border-radius: var(--radius-xs);
		background-color: var(--comment-bg);
		color: var(--comment-ink);
		font-size: 11px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		line-height: 1;
	}

	/* Publish Pre-Flight Popover */
	.publish-anchor {
		position: relative;
		margin-left: auto;
	}

	.publish-popover {
		position: absolute;
		top: calc(100% + 8px);
		right: 0;
		z-index: 50;
		width: min(320px, calc(100vw - 24px));
		max-height: calc(100dvh - var(--document-row) - 16px);
		overflow-y: auto;
		padding: 16px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		box-shadow: var(--shadow-popover);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.pub-head {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.pub-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.pub-url {
		font-family: var(--font-mono);
		font-size: 11.5px;
		color: var(--ink-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pub-checks {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.pub-check {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12.5px;
		line-height: 1.35;
		color: var(--ink-secondary);
	}

	.pub-mark {
		flex: none;
		width: 16px;
		height: 16px;
		border-radius: var(--radius-xs);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 11px;
		font-weight: 600;
	}

	.pub-check--ok .pub-mark {
		color: var(--status-live);
		background-color: var(--bg-subtle);
	}

	.pub-check--warn {
		color: var(--ink-primary);
	}

	.pub-check--warn .pub-mark {
		color: var(--status-draft);
		background-color: var(--comment-bg);
	}

	.pub-check--err {
		color: var(--status-danger);
	}

	.pub-check--err .pub-mark {
		color: var(--status-danger);
		background-color: var(--danger-soft);
	}

	.pub-fix-btn {
		margin-left: auto;
		flex: none;
		border: 0;
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--accent);
		cursor: pointer;
	}

	.pub-fix-btn:hover {
		background-color: var(--accent-soft);
	}

	.pub-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding-top: 4px;
		border-top: 1px solid var(--line-hairline);
	}

	/* Guard Banners */
	.guard-banner {
		flex: none;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 20px;
		background-color: var(--bg-subtle);
		border-bottom: 1px solid var(--status-draft);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.guard-banner--info {
		border-bottom-color: var(--accent);
	}

	.guard-banner--danger {
		background-color: var(--danger-soft);
		border-bottom-color: var(--status-danger);
		color: var(--status-danger);
		font-weight: 500;
	}

	.guard-actions {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	/* Workspace 2-column body (Editor Canvas + Right Inspector) */
	.workspace-body {
		flex: 1;
		min-height: 0;
		display: flex;
	}

	.canvas-scroll {
		flex: 1;
		min-width: 0;
		min-height: 0;
		overflow-y: auto;
		padding: 36px 40px 96px;
		scrollbar-width: thin;
		scrollbar-color: var(--line-hairline) transparent;
	}

	.doc-sheet {
		max-width: 700px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	/* Quiet borderless metadata strip above Title */
	.doc-meta-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 4px;
	}

	.doc-meta-chips {
		min-width: 0;
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.meta-chip {
		min-width: 0;
		max-width: 100%;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		color: var(--ink-muted);
		font-size: 12.5px;
		transition:
			background-color 130ms var(--ease),
			border-color 130ms var(--ease),
			color 130ms var(--ease);
	}

	.meta-chip:hover,
	.meta-chip:focus-within {
		border-color: var(--line-control);
		background-color: var(--bg-page);
		color: var(--ink-primary);
	}

	.meta-chip:focus-within {
		border-color: var(--accent);
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.meta-chip--action {
		background: transparent;
		border-style: dashed;
		font-weight: 500;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.meta-chip--action:hover {
		border-style: solid;
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.meta-chip-select,
	.meta-chip-input {
		min-width: 0;
		max-width: 200px;
		field-sizing: content;
		border: 0;
		background: transparent;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-secondary);
		outline: none;
		padding: 0;
		cursor: pointer;
	}

	.meta-chip-input {
		width: 144px;
		min-width: min(80px, 100%);
		cursor: text;
	}

	.meta-chip-input::placeholder {
		color: var(--ink-muted);
		font-weight: 400;
	}

	.meta-sep {
		color: var(--line-control);
		font-size: 12px;
		user-select: none;
	}

	.doc-stats {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		font-size: 12px;
		color: var(--ink-muted);
	}

	.doc-stats-dot {
		color: var(--line-control);
	}

	.doc-views-pill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 24px;
		padding: 0 8px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		font-size: 11.5px;
		color: var(--ink-secondary);
		transition:
			border-color 140ms var(--ease),
			color 140ms var(--ease),
			background-color 140ms var(--ease);
	}

	.doc-views-pill:hover {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--ink-primary);
	}

	.doc-views-pill strong {
		color: var(--ink-primary);
		font-weight: 600;
	}

	.doc-views-sep {
		color: var(--line-control);
	}

	.doc-views-trend {
		font-weight: 600;
	}

	.doc-views-trend--up {
		color: var(--status-live);
	}

	.doc-views-trend--down {
		color: var(--status-danger);
	}

	.doc-views-trend--flat {
		color: var(--ink-muted);
	}

	.doc-views-trend--new {
		color: var(--accent);
	}

	.title-input {
		width: 100%;
		border: 0;
		padding: 0;
		resize: none;
		overflow: hidden;
		background: transparent;
		font-family: var(--font-display);
		font-size: 32px;
		font-weight: 600;
		line-height: 1.18;
		letter-spacing: -0.025em;
		color: var(--ink-primary);
		outline: none;
	}

	.title-input:focus-visible,
	.excerpt-input:focus-visible {
		box-shadow: -2px 0 var(--accent);
	}

	.title-input::placeholder {
		color: var(--ink-muted);
		opacity: 0.65;
	}

	.excerpt-input {
		width: 100%;
		border: 0;
		padding: 0 0 8px;
		resize: none;
		overflow: hidden;
		background: transparent;
		font-family: var(--font-serif);
		font-size: 16.5px;
		line-height: 1.55;
		color: var(--ink-secondary);
		outline: none;
	}

	.excerpt-input::placeholder {
		color: var(--ink-muted);
		opacity: 0.7;
	}

	.sheet-cover {
		margin-top: 4px;
	}

	.sheet-cover figcaption {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding-top: 4px;
		font-size: 12px;
		color: var(--ink-muted);
		overflow-wrap: anywhere;
	}

	.sheet-cover-edit {
		flex: none;
		min-height: 32px;
		padding: 0;
		border: 0;
		background: transparent;
		font-weight: 500;
		color: var(--accent);
		cursor: pointer;
	}

	.sheet-cover-edit:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	/* Raw Markdown Mode */
	.raw-pane {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		overflow: hidden;
		margin-top: 4px;
		transition: border-color 140ms var(--ease);
	}

	.raw-pane:focus-within {
		border-color: var(--accent);
	}

	.raw-head {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.raw-head-title {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.raw-head-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.raw-action-btn {
		height: 28px;
		padding: 0 10px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.raw-action-btn:hover:not(:disabled) {
		border-color: var(--line-control);
	}

	.raw-action-btn--draw {
		border-color: var(--accent);
		color: var(--accent);
	}

	.raw-action-btn--draw:hover:not(:disabled) {
		background-color: var(--accent-soft);
		border-color: var(--accent);
	}

	.body-textarea {
		width: 100%;
		min-height: 540px;
		padding: 16px;
		border: 0;
		resize: vertical;
		background-color: var(--bg-page);
		font-family: var(--font-mono);
		font-size: 13.5px;
		line-height: 1.65;
		color: var(--ink-primary);
		outline: none;
	}

	/* Live Preview */
	.preview-view {
		max-width: var(--prose-max);
		margin: 0 auto;
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.preview-meta {
		display: flex;
		flex-wrap: wrap;
		overflow-wrap: anywhere;
		align-items: center;
		gap: 8px;
		font-size: 12.5px;
		color: var(--ink-muted);
	}

	.preview-issue {
		color: var(--accent);
		font-weight: 600;
	}

	.preview-badge {
		margin-left: auto;
		font-size: 12px;
		color: var(--ink-muted);
	}

	.preview-title {
		overflow-wrap: anywhere;
		font-family: var(--font-display);
		font-size: 34px;
		font-weight: 600;
		line-height: 1.15;
		letter-spacing: -0.025em;
	}

	.preview-deck {
		font-family: var(--font-serif);
		font-size: 17.5px;
		line-height: 1.56;
		color: var(--ink-secondary);
	}

	.preview-cover figcaption {
		margin-top: var(--space-2);
		font-size: 12px;
		color: var(--ink-muted);
	}

	.preview-skeleton {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding-top: 8px;
	}

	.skel-line {
		display: block;
		height: 14px;
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		animation: cms-pulse 1.4s ease-in-out infinite;
	}

	.skel-line--w80 {
		width: 80%;
	}

	.skel-line--w95 {
		width: 95%;
	}

	.skel-line--w70 {
		width: 70%;
	}

	@keyframes cms-pulse {
		0%,
		100% {
			opacity: 0.5;
		}
		50% {
			opacity: 1;
		}
	}

	/* Empty Workspace */
	.cms-empty {
		margin: auto;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
		padding: 32px;
		color: var(--ink-muted);
	}

	.cms-empty h2 {
		font-size: 20px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.cms-empty p {
		font-size: 14px;
		color: var(--ink-secondary);
		max-width: 340px;
	}

	.sb-new-btn:focus-visible,
	.sb-search:focus-visible,
	.sb-search-clear:focus-visible,
	.filter-tab:focus-visible,
	.sb-group-toggle:focus-visible,
	.sb-group-action:focus-visible,
	.ft-special:focus-visible,
	.git-status-btn:focus-visible,
	.git-btn:focus-visible,
	.icon-btn:focus-visible,
	.mode-btn:focus-visible,
	.tb-btn:focus-visible,
	.raw-action-btn:focus-visible,
	.sheet-cover-edit:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.collab-presence {
		max-width: 24%;
		overflow-x: auto;
		scrollbar-width: thin;
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.collab-peer-pill,
	.collab-state-pill {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 26px;
		padding: 0 8px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		white-space: nowrap;
	}

	.collab-peer-pill {
		border-color: var(--line-control);
		background-color: var(--bg-page);
		color: var(--ink-primary);
		cursor: pointer;
	}

	.collab-peer-pill:hover {
		background-color: var(--bg-subtle);
	}

	.collab-peer-dot,
	.collab-live-dot {
		width: 7px;
		height: 7px;
		border-radius: 999px;
		flex: none;
	}

	.collab-live-dot {
		background-color: var(--status-live);
	}

	.collab-state-pill--warn {
		color: var(--status-draft);
	}

	.collab-peer-name {
		max-width: 110px;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.doc-tags-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-bottom: 8px;
	}

	.doc-tag-chip {
		max-width: 100%;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		height: 24px;
		padding: 0 4px 0 8px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.doc-tag-chip span,
	.preview-tag-chip {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.doc-tag-remove {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 16px;
		height: 16px;
		border: 0;
		border-radius: 2px;
		background: transparent;
		color: var(--ink-muted);
		font-size: 13px;
		line-height: 1;
		cursor: pointer;
	}

	.doc-tag-remove:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.doc-tag-input {
		flex: 1 1 160px;
		min-width: 120px;
		height: 24px;
		padding: 0 6px;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12.5px;
		color: var(--ink-primary);
		outline: none;
	}

	.doc-tag-input::placeholder {
		color: var(--ink-muted);
	}

	.doc-tag-input:focus {
		border-color: var(--line-control);
		background-color: var(--bg-subtle);
	}

	.preview-tag-chip {
		display: block;
		max-width: 100%;
		line-height: 22px;
		align-items: center;
		height: 24px;
		padding: 0 8px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
	}

	/* Adapt to the editor width, which also changes when the explorer is toggled. */
	@container toolbar (max-width: 900px) {
		.publish-long,
		.tb-view .tb-btn-label,
		.saved-time {
			display: none;
		}

		.publish-short {
			display: inline;
		}

		.tb-info {
			flex-direction: column;
			align-items: flex-start;
			gap: 0;
		}

		.collab-presence {
			max-width: 18%;
		}
	}

	@container toolbar (max-width: 820px) {
		.tb-glossary .tb-btn-label {
			display: none;
		}
	}

	@container toolbar (max-width: 680px) {
		.tb-document,
		.tb-tools {
			padding-inline: 8px;
			gap: 4px;
		}

		.tb-btn-label,
		.collab-presence:has(.collab-state-pill:not(.collab-state-pill--warn)) {
			display: none;
		}

		.tb-save svg {
			display: block;
		}

		.tb-document .icon-btn,
		.tb-btn:not(.tb-btn--primary) {
			width: 36px;
			height: 36px;
			padding-inline: 0;
		}

		.tb-btn svg {
			width: 16px;
			height: 16px;
		}

		.tb-btn--primary {
			padding-inline: 8px;
			font-size: 12px;
			height: 36px;
		}

		.comments-count-badge,
		.details-warn-dot {
			position: absolute;
			right: 0;
			top: 0;
		}

		.mode-toggle {
			gap: 8px;
		}
	}

	@container toolbar (max-width: 460px) {
		.tb-document {
			flex-wrap: wrap;
		}

		.collab-presence {
			order: 1;
			width: 100%;
			max-width: none;
			padding-bottom: 4px;
		}

		.tb-info {
			min-width: 76px;
		}

		.status-pill {
			font-size: 11px;
			gap: 4px;
		}

		.tb-status-live span {
			font-size: 11px;
		}

		.mode-btn {
			font-size: 12px;
		}
	}

	@container toolbar (max-width: 390px) {
		.tb-document,
		.tb-tools {
			gap: 2px;
		}

		.tb-document .icon-btn,
		.tb-btn:not(.tb-btn--primary) {
			width: 32px;
		}

		.mode-toggle {
			gap: 2px;
		}
	}

	@container toolbar (max-width: 340px) {
		.mode-btn {
			padding-inline: 2px;
			font-size: 11px;
		}
	}

	@media (max-width: 1180px) {
		.drawer-backdrop--inspector {
			display: block;
			position: fixed;
			inset: 0;
			z-index: 45;
			border: 0;
			background-color: rgba(16, 18, 22, 0.36);
			cursor: pointer;
		}
	}

	@media (max-width: 960px) {
		.cms-shell,
		.cms-shell--collapsed {
			grid-template-columns: minmax(0, 1fr);
		}

		.icon-btn.sb-close-mobile {
			display: inline-flex;
		}

		.drawer-backdrop {
			display: block;
			position: fixed;
			inset: 0;
			z-index: 44;
			border: 0;
			background-color: rgba(16, 18, 22, 0.42);
			cursor: pointer;
		}

		.cms-sidebar,
		.cms-sidebar--collapsed {
			position: fixed;
			top: 0;
			bottom: 0;
			left: 0;
			z-index: 45;
			width: min(304px, 92vw);
			visibility: hidden;
			pointer-events: none;
			border-right: 1px solid var(--line-hairline);
			transform: translateX(-100%);
			transition: transform 180ms var(--ease);
			box-shadow: var(--shadow-popover);
		}

		.cms-sidebar--open {
			visibility: visible;
			pointer-events: auto;
			transform: translateX(0);
		}

		.canvas-scroll {
			padding: 20px 16px 64px;
		}

		.title-input,
		.preview-title {
			font-size: 26px;
		}

		.guard-banner {
			padding: 8px 12px;
			gap: 8px;
			font-size: 12px;
		}

		.guard-actions .mini-btn {
			padding-inline: 8px;
		}

		.meta-sep {
			display: none;
		}

		.meta-chip-select {
			max-width: 132px;
		}

		.meta-chip-input {
			width: auto;
			min-width: 84px;
			max-width: 160px;
		}

		.doc-tags-row {
			gap: 6px;
			margin-bottom: 4px;
		}

		.doc-tag-input {
			flex-basis: 80px;
			min-width: 76px;
		}
	}

	/* Keep the tree reachable in landscape and when the on-screen keyboard opens. */
	@media (max-height: 600px) {
		.cms-sidebar {
			overflow-y: auto;
			scrollbar-width: thin;
		}

		.sb-header {
			position: sticky;
			top: 0;
			z-index: 1;
			background-color: var(--bg-subtle);
		}

		.sb-scroll {
			flex: 1 0 auto;
			overflow: visible;
		}
	}

	/* Keyboard Shortcuts Dialog */
	.sc-backdrop {
		position: fixed;
		inset: 0;
		z-index: 60;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
		background-color: rgba(16, 18, 22, 0.36);
	}

	.sc-dialog {
		width: 100%;
		max-width: 440px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		box-shadow: var(--shadow-popover);
		overflow: hidden;
	}

	.sc-head {
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		border-bottom: 1px solid var(--line-hairline);
	}

	.sc-title {
		font-size: 14px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.sc-body {
		padding: 12px 16px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.sc-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 28px;
		font-size: 13px;
		color: var(--ink-secondary);
	}

	.sc-row > span:last-child {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.sb-sort-select:focus-visible,
	.sb-quick-trigger:focus-visible,
	.pub-fix-btn:focus-visible,
	.folder-create-input:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.editor-mode-wrap[hidden] {
		display: none;
	}

	@media (prefers-reduced-motion: reduce) {
		.skel-line {
			animation: none;
		}
		.cms-sidebar {
			transition: none;
		}
	}
</style>
