<script lang="ts">
	import { untrack } from 'svelte';
	import { beforeNavigate, replaceState } from '$app/navigation';
	import type { Folder, Post } from '#lib/server/db';
	import type { GitSyncResult, GitSyncStatus } from '#lib/server/gitSync';
	import {
		buildFolderBreadcrumb,
		buildFolderTree,
		flattenFolderOptions,
		getFolderDescendantIds
	} from '#lib/folders';
	import NyxtaLogo from '#lib/components/NyxtaLogo.svelte';
	import NotionEditor from '#lib/components/NotionEditor.svelte';
	import FolderTreeBranch from '#lib/components/FolderTreeBranch.svelte';
	import DrawPickerModal from '#lib/components/DrawPickerModal.svelte';
	import DrawEmbedModal from '#lib/components/DrawEmbedModal.svelte';
	import type {
		DrawDrawingItem,
		DrawSnapshotResponse,
		DrawSpace,
		DrawUploadMetaClient
	} from '#lib/drawTypes';
	import { attachCodeCopy } from '#lib/copyCode';
	import { formatGermanDate, formatIssueNumber, isValidSlug, slugify } from '#lib/slug';

	interface LocalDraftSnapshot {
		title: string;
		slug: string;
		excerpt: string;
		topic: string;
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

	let { data } = $props();

	const initialData = untrack(() => ({
		posts: [...data.posts],
		folders: [...data.folders],
		gitSync: { ...data.gitSync },
		draw: { ...data.draw },
		drawingUploads: { ...data.drawingUploads },
		selectedId: data.initialSelectedId,
		previewHtml: data.initialPreviewHtml || ''
	}));

	let posts = $state<Post[]>(initialData.posts);
	let folders = $state<Folder[]>(initialData.folders);
	let gitSyncStatus = $state<GitSyncStatus>(initialData.gitSync);
	const drawStatus = initialData.draw;
	let drawingUploads = $state<Record<string, DrawUploadMetaClient>>(initialData.drawingUploads);

	// Draw picker & embed modal state
	type DrawFlowTarget =
		| { kind: 'editor-insert' }
		| { kind: 'raw-insert' }
		| { kind: 'cover-insert' }
		| { kind: 'editor-replace'; oldUrl: string; uploadId: string }
		| { kind: 'cover-replace'; oldUrl: string; uploadId: string };

	let drawPickerTarget = $state<DrawFlowTarget | null>(null);
	let drawEmbedSession = $state<{
		drawingId: string;
		drawingName: string;
		drawingSpace: DrawSpace;
		target: DrawFlowTarget;
	} | null>(null);
	let refreshingDrawUrl = $state<string | null>(null);
	let brokenDrawMeta = $state<{ meta: DrawUploadMetaClient; message: string } | null>(null);
	let notionEditorRef = $state<{
		insertImage: (attrs: { src: string; alt?: string; title?: string }) => void;
		replaceImageSrc: (oldSrc: string, next: { src: string; alt?: string }) => boolean;
	} | null>(null);

	let selectedId = $state<number | null>(initialData.selectedId);
	let selectedFolderId = $state<number | 'all' | 'unfiled'>('all');
	let filter = $state<'all' | 'draft' | 'published'>('all');
	let searchQuery = $state('');
	let editorMode = $state<'editor' | 'markdown' | 'preview'>('editor');
	let detailsOpen = $state(false);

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
	let topic = $state('Sicherheit');
	let folderId = $state<number | null>(null);
	let coverImage = $state('');
	let coverCaption = $state('');
	let bodyMd = $state('');
	let previewHtml = $state(initialData.previewHtml);

	let saving = $state(false);
	let syncingGit = $state(false);
	let uploading = $state(false);
	let dirty = $state(false);
	let statusNotice = $state('');
	let errorNotice = $state('');
	let confirmDelete = $state(false);
	let confirmUnpublish = $state(false);
	let sidebarOpen = $state(false);
	let dark = $state(false);
	let previewLoading = $state(false);
	let previewError = $state('');
	let pendingSwitch = $state<null | { type: 'select'; post: Post } | { type: 'new' }>(null);
	let restorableDraft = $state<LocalDraftSnapshot | null>(null);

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
		if (dirty && typeof window !== 'undefined') {
			const ok = window.confirm(
				'Du hast ungespeicherte Änderungen im Editor. Seite wirklich verlassen?'
			);
			if (!ok) {
				navigation.cancel();
			}
		}
	});

	let previewProseEl: HTMLElement | undefined = $state();
	let coverFileInput: HTMLInputElement | undefined = $state();
	let rawFileInput: HTMLInputElement | undefined = $state();
	let rawTextareaEl: HTMLTextAreaElement | undefined = $state();
	let titleTextareaEl: HTMLTextAreaElement | undefined = $state();
	let excerptTextareaEl: HTMLTextAreaElement | undefined = $state();

	function autosizeTextarea(el: HTMLTextAreaElement | undefined) {
		if (!el) return;
		el.style.height = 'auto';
		el.style.height = `${el.scrollHeight}px`;
	}

	$effect(() => {
		void title;
		autosizeTextarea(titleTextareaEl);
	});

	$effect(() => {
		void excerpt;
		autosizeTextarea(excerptTextareaEl);
	});

	$effect(() => {
		const el = previewProseEl;
		if (!el) return;
		return attachCodeCopy(el);
	});

	const selectedPost = $derived(posts.find((p) => p.id === selectedId) ?? null);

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

	const currentPostFolderLabel = $derived(
		buildFolderBreadcrumb(folderId, folders) || 'Ohne Ordner'
	);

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

	const postsInSelectedFolder = $derived.by(() => {
		if (selectedFolderId === 'all') return posts;
		if (selectedFolderId === 'unfiled') return posts.filter((p) => p.folder_id === null);
		const allowed = getFolderDescendantIds(selectedFolderId, folders);
		return posts.filter((p) => p.folder_id !== null && allowed.has(p.folder_id));
	});

	const counts = $derived({
		all: postsInSelectedFolder.length,
		draft: postsInSelectedFolder.filter((p) => p.status === 'draft').length,
		published: postsInSelectedFolder.filter((p) => p.status === 'published').length
	});

	const filteredPosts = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return postsInSelectedFolder.filter((p) => {
			if (filter !== 'all' && p.status !== filter) return false;
			if (!q) return true;
			return (
				p.title.toLowerCase().includes(q) ||
				p.slug.toLowerCase().includes(q) ||
				p.topic.toLowerCase().includes(q) ||
				p.excerpt.toLowerCase().includes(q)
			);
		});
	});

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
		pendingSwitch = null;
		confirmDelete = false;
		confirmUnpublish = false;
		errorNotice = '';
		previewError = '';
		restorableDraft = null;
		if (!post) {
			selectedId = null;
			title = '';
			slug = '';
			excerpt = '';
			topic = 'Notizen';
			folderId = null;
			coverImage = '';
			coverCaption = '';
			bodyMd = '';
			previewHtml = '';
			dirty = false;
			if (updateUrl) syncUrlPostId(null);
			return;
		}
		selectedId = post.id;
		title = post.title;
		slug = post.slug;
		slugTouched = true;
		excerpt = post.excerpt;
		topic = post.topic;
		folderId = post.folder_id;
		coverImage = post.cover_image || '';
		coverCaption = post.cover_caption || '';
		bodyMd = post.body_md;
		dirty = false;
		sidebarOpen = false;
		if (updateUrl) syncUrlPostId(post.id);

		const savedLocal = readLocalDraft(post.id);
		if (
			savedLocal &&
			(savedLocal.bodyMd !== post.body_md ||
				savedLocal.title !== post.title ||
				savedLocal.excerpt !== post.excerpt)
		) {
			restorableDraft = savedLocal;
		}

		if (!keepPreview) {
			previewHtml = '';
			if (editorMode === 'preview') {
				void refreshPreview(post.body_md);
			}
		}
	}

	function restoreLocalDraft() {
		if (!restorableDraft) return;
		title = restorableDraft.title;
		slug = restorableDraft.slug;
		excerpt = restorableDraft.excerpt;
		topic = restorableDraft.topic;
		folderId = restorableDraft.folderId;
		coverImage = restorableDraft.coverImage;
		coverCaption = restorableDraft.coverCaption;
		bodyMd = restorableDraft.bodyMd;
		dirty = true;
		restorableDraft = null;
		statusNotice = 'Lokaler Entwurf wiederhergestellt';
	}

	function dismissLocalDraft() {
		clearLocalDraft(selectedId);
		restorableDraft = null;
	}

	function requestSelectPost(post: Post) {
		if (post.id === selectedId) {
			sidebarOpen = false;
			return;
		}
		if (dirty) {
			pendingSwitch = { type: 'select', post };
			sidebarOpen = false;
			return;
		}
		loadPostIntoEditor(post);
	}

	function requestCreateNewPost() {
		if (dirty) {
			pendingSwitch = { type: 'new' };
			sidebarOpen = false;
			return;
		}
		void createNewPost();
	}

	async function resolvePendingSwitch(action: 'save' | 'discard' | 'cancel') {
		const target = pendingSwitch;
		if (!target || action === 'cancel') {
			pendingSwitch = null;
			return;
		}
		if (action === 'save') {
			const ok = await savePost();
			if (!ok) return;
		} else {
			clearLocalDraft(selectedId);
			dirty = false;
		}
		pendingSwitch = null;
		if (target.type === 'select') {
			loadPostIntoEditor(target.post);
		} else {
			await createNewPost();
		}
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
				body: JSON.stringify({ markdown })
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
		editorMode = next;
		if (next === 'preview') {
			void refreshPreview(bodyMd);
		}
	}

	function onTitleInput(value: string) {
		title = value;
		if (!slugTouched) {
			slug = slugify(value);
		}
		dirty = true;
	}

	function onBodyChange(nextMd: string) {
		bodyMd = nextMd;
		dirty = true;
	}

	async function createNewPost() {
		saving = true;
		errorNotice = '';
		try {
			const initialFolderId = typeof selectedFolderId === 'number' ? selectedFolderId : null;
			const res = await fetch('/api/posts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title: 'Neuer Entwurf',
					excerpt: '',
					topic: 'Notizen',
					folder_id: initialFolderId,
					body_md: '',
					status: 'draft'
				})
			});
			if (!res.ok) throw new Error('Beitrag konnte nicht angelegt werden.');
			const out = (await res.json()) as {
				post: Post;
				gitSync?: GitSyncResult;
				gitSyncStatus?: GitSyncStatus;
			};
			posts = [out.post, ...posts];
			if (out.gitSyncStatus) gitSyncStatus = out.gitSyncStatus;
			filter = 'all';
			searchQuery = '';
			editorMode = 'editor';
			loadPostIntoEditor(out.post);
			slugTouched = false;
			statusNotice = `Neuer Entwurf angelegt${formatGitSyncHint(out.gitSync)}`;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Fehler beim Anlegen';
		} finally {
			saving = false;
		}
	}

	async function savePost(targetStatus?: 'draft' | 'published'): Promise<boolean> {
		if (!selectedPost || saving) return false;
		if (slug.trim() && !isValidSlug(slug.trim())) {
			detailsOpen = true;
			errorNotice = 'Ungültiger URL-Slug (nur Kleinbuchstaben, Ziffern und Bindestriche).';
			return false;
		}
		saving = true;
		errorNotice = '';
		try {
			const res = await fetch(`/api/posts/${selectedPost.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title,
					slug: slug || slugify(title),
					excerpt,
					topic,
					folder_id: folderId,
					cover_image: coverImage || null,
					cover_caption: coverCaption || null,
					body_md: bodyMd,
					status: targetStatus ?? selectedPost.status
				})
			});
			if (!res.ok) {
				const errJson = (await res.json().catch(() => null)) as { message?: string } | null;
				const errText = errJson?.message || (await res.text().catch(() => '')) || 'Speichern fehlgeschlagen';
				throw new Error(errText);
			}
			const out = (await res.json()) as {
				post: Post;
				gitSync?: GitSyncResult;
				gitSyncStatus?: GitSyncStatus;
			};
			posts = posts.map((p) => (p.id === out.post.id ? out.post : p));
			if (out.gitSyncStatus) gitSyncStatus = out.gitSyncStatus;
			slug = out.post.slug;
			folderId = out.post.folder_id;
			dirty = false;
			confirmUnpublish = false;
			clearLocalDraft(out.post.id);
			restorableDraft = null;
			const baseLabel =
				targetStatus === 'published'
					? 'Veröffentlicht'
					: targetStatus === 'draft'
						? 'Auf Entwurf gesetzt'
						: 'Gespeichert';
			statusNotice = `${baseLabel}${formatGitSyncHint(out.gitSync)}`;
			if (out.gitSync?.error) {
				errorNotice = `Beitrag gespeichert, aber Git-Sync meldet: ${out.gitSync.error}`;
			}
			return true;
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Fehler beim Speichern';
			return false;
		} finally {
			saving = false;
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
				body: JSON.stringify({ folder_id: targetFolderId })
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
		dirty = true;
		statusNotice = `Titelbild gesetzt (${out.filename})`;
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
			onBodyChange(bodyMd + snippet);
			return;
		}
		const start = el.selectionStart;
		const end = el.selectionEnd;
		onBodyChange(bodyMd.slice(0, start) + snippet + bodyMd.slice(end));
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
				draw_exported_at: snapshot.exportedAt
			}
		};
	}

	function applyDrawingSnapshot(target: DrawFlowTarget, snapshot: DrawSnapshotResponse) {
		registerDrawingSnapshotMeta(snapshot);
		brokenDrawMeta = null;
		errorNotice = '';

		if (target.kind === 'editor-insert') {
			if (editorMode === 'editor' && notionEditorRef) {
				notionEditorRef.insertImage({ src: snapshot.url, alt: snapshot.drawingName });
			} else {
				insertRawMarkdownSnippet(`\n![${snapshot.drawingName}](${snapshot.url})\n`);
			}
			statusNotice = `Drawing-Snapshot eingefügt (${snapshot.drawingName})`;
		} else if (target.kind === 'raw-insert') {
			insertRawMarkdownSnippet(`\n![${snapshot.drawingName}](${snapshot.url})\n`);
			statusNotice = `Drawing-Snapshot eingefügt (${snapshot.drawingName})`;
		} else if (target.kind === 'cover-insert') {
			coverImage = snapshot.url;
			if (!coverCaption.trim()) {
				coverCaption = snapshot.drawingName;
			}
			dirty = true;
			statusNotice = `Drawing als Titelbild gesetzt (${snapshot.drawingName})`;
		} else if (target.kind === 'editor-replace') {
			const replacedInEditor =
				editorMode === 'editor' && notionEditorRef
					? notionEditorRef.replaceImageSrc(target.oldUrl, {
							src: snapshot.url,
							alt: snapshot.drawingName
						})
					: false;
			if (!replacedInEditor && bodyMd.includes(target.oldUrl)) {
				onBodyChange(bodyMd.split(target.oldUrl).join(snapshot.url));
			}
			dirty = true;
			statusNotice = `Drawing-Snapshot aktualisiert (${snapshot.drawingName})`;
		} else if (target.kind === 'cover-replace') {
			coverImage = snapshot.url;
			dirty = true;
			statusNotice = `Titelbild-Snapshot aktualisiert (${snapshot.drawingName})`;
		}

		drawPickerTarget = null;
		drawEmbedSession = null;
	}

	function openDrawEmbedForNewOrPick(drawing: DrawDrawingItem) {
		const target = drawPickerTarget ?? { kind: 'editor-insert' as const };
		drawPickerTarget = null;
		drawEmbedSession = {
			drawingId: drawing.id,
			drawingName: drawing.name,
			drawingSpace: drawing.space,
			target
		};
	}

	function openDrawEmbedForExisting(meta: DrawUploadMetaClient, kind: 'editor-replace' | 'cover-replace') {
		if (!meta.draw_drawing_id) return;
		brokenDrawMeta = null;
		drawEmbedSession = {
			drawingId: meta.draw_drawing_id,
			drawingName: meta.draw_drawing_name || 'Drawing',
			drawingSpace: meta.draw_space || 'private',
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
				{ method: 'POST' }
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
					draw_exported_at: null
				}
			};
			if (brokenDrawMeta?.meta.id === meta.id) {
				brokenDrawMeta = null;
			}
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
		}
	}

	async function triggerGitPull() {
		syncingGit = true;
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
				status: GitSyncStatus;
				posts: Post[];
				folders: Folder[];
			};
			gitSyncStatus = out.status;
			if (out.posts) posts = out.posts;
			if (out.folders) folders = out.folders;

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
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
			e.preventDefault();
			if (!saving && selectedPost) {
				void savePost();
			}
		}
		if (e.key === 'Escape' && sidebarOpen) {
			sidebarOpen = false;
		}
	}

	function handleBeforeUnload(e: BeforeUnloadEvent) {
		if (dirty) {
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

<svelte:window onkeydown={handleKeydown} onbeforeunload={handleBeforeUnload} />

<svelte:head>
	<title>Redaktion — nyxta.dev</title>
</svelte:head>

<div class="cms-root">
	<div class="sig-rule" aria-hidden="true"></div>
	<div class="cms-shell">
		{#if sidebarOpen}
			<button
				type="button"
				class="sb-backdrop"
				aria-label="Seitenleiste schließen"
				onclick={() => (sidebarOpen = false)}
			></button>
		{/if}
		<aside
			class="cms-sidebar"
			class:cms-sidebar--open={sidebarOpen}
			aria-label="Ordner und Beiträge"
		>
			<div class="sb-top">
				<div class="sb-brand">
					<a href="/" class="sb-brand-link" aria-label="nyxta.dev Startseite">
						<NyxtaLogo size="xs" decorative />
					</a>
					<div class="sb-brand-right">
						<span class="sb-brand-tag">Redaktion</span>
						<button
							type="button"
							class="sb-close-mobile"
							aria-label="Seitenleiste schließen"
							onclick={() => (sidebarOpen = false)}
						>
							×
						</button>
					</div>
				</div>

				<button
					type="button"
					class="btn btn--primary btn--block"
					onclick={requestCreateNewPost}
					disabled={saving}
				>
					Neuer Beitrag
				</button>

				<div class="sb-search-wrap">
					<input
						type="search"
						class="sb-search"
						bind:value={searchQuery}
						placeholder="Beiträge durchsuchen …"
						aria-label="Beiträge durchsuchen"
					/>
				</div>

				<div class="folder-section">
					<div class="folder-section-head">
						<span class="folder-section-title">Ordner</span>
						<button
							type="button"
							class="folder-add-btn"
							onclick={() => {
								creatingRootFolder = !creatingRootFolder;
								creatingParentId = null;
								newRootFolderName = '';
							}}
						>
							+ Ordner
						</button>
					</div>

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
							<button type="submit" class="folder-create-ok">OK</button>
							<button
								type="button"
								class="folder-create-cancel"
								aria-label="Abbrechen"
								onclick={() => (creatingRootFolder = false)}
							>
								×
							</button>
						</form>
					{/if}

					{#if pendingDeleteFolder}
						<div class="folder-delete-confirm" role="alert">
							<p>Ordner „{pendingDeleteFolder.name}“ löschen? Beiträge bleiben erhalten.</p>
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

					<ul class="folder-tree" aria-label="Ordnerstruktur">
						<li>
							<button
								type="button"
								class="ft-special"
								class:ft-special--active={selectedFolderId === 'all'}
								aria-pressed={selectedFolderId === 'all'}
								onclick={() => (selectedFolderId = 'all')}
							>
								<span>Alle Beiträge</span>
								<span class="mono ft-special-count">{posts.length}</span>
							</button>
						</li>
						<li>
							<button
								type="button"
								class="ft-special"
								class:ft-special--active={selectedFolderId === 'unfiled'}
								class:ft-special--drop={dragOverFolderId === 'unfiled'}
								aria-pressed={selectedFolderId === 'unfiled'}
								onclick={() => (selectedFolderId = 'unfiled')}
								ondragover={(e) => {
									if (e.dataTransfer?.types.includes('application/x-nyxta-post-id')) {
										e.preventDefault();
										dragOverFolderId = 'unfiled';
									}
								}}
								ondragleave={() => (dragOverFolderId = null)}
								ondrop={(e) => {
									const raw = e.dataTransfer?.getData('application/x-nyxta-post-id');
									if (raw) {
										e.preventDefault();
										const pid = Number.parseInt(raw, 10);
										if (Number.isFinite(pid)) void movePostToFolder(pid, null);
									}
								}}
							>
								<span>Ohne Ordner</span>
								<span class="mono ft-special-count">{unfiledCount}</span>
							</button>
						</li>
						<FolderTreeBranch
							nodes={folderTree}
							{selectedFolderId}
							expandedIds={expandedFolderIds}
							{dragOverFolderId}
							{editingFolderId}
							{creatingParentId}
							renameDraft={renameFolderDraft}
							newChildName={newChildFolderName}
							onSelect={(id) => (selectedFolderId = id)}
							onToggleExpand={toggleFolderExpanded}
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
							onDragOverFolder={(targetId) => (dragOverFolderId = targetId)}
							onDragLeaveFolder={() => (dragOverFolderId = null)}
							onRenameDraftChange={(v) => (renameFolderDraft = v)}
							onNewChildNameChange={(v) => (newChildFolderName = v)}
						/>
					</ul>
				</div>

				<div class="posts-section-head">
					<span class="posts-section-title" title={activeFolderName}>{activeFolderName}</span>
					<span class="posts-drag-hint">Ziehen zum Sortieren</span>
				</div>

				<div class="filter-tabs" role="group" aria-label="Status filtern">
					<button
						type="button"
						aria-pressed={filter === 'all'}
						class="filter-tab"
						class:filter-tab--active={filter === 'all'}
						onclick={() => (filter = 'all')}
					>
						Alle {counts.all}
					</button>
					<button
						type="button"
						aria-pressed={filter === 'draft'}
						class="filter-tab"
						class:filter-tab--active={filter === 'draft'}
						onclick={() => (filter = 'draft')}
					>
						Entwürfe {counts.draft}
					</button>
					<button
						type="button"
						aria-pressed={filter === 'published'}
						class="filter-tab"
						class:filter-tab--active={filter === 'published'}
						onclick={() => (filter = 'published')}
					>
						Live {counts.published}
					</button>
				</div>

				<ul class="post-list">
					{#if filteredPosts.length === 0}
						<li class="post-list-empty">Keine Beiträge in dieser Ansicht.</li>
					{:else}
						{#each filteredPosts as post (post.id)}
							{@const folderPath = buildFolderBreadcrumb(post.folder_id, folders)}
							<li>
								<button
									type="button"
									class="post-row"
									class:post-row--active={post.id === selectedId}
									aria-current={post.id === selectedId ? 'true' : undefined}
									draggable="true"
									ondragstart={(e) => {
										e.dataTransfer?.setData('application/x-nyxta-post-id', String(post.id));
										if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
									}}
									ondragend={() => (dragOverFolderId = null)}
									onclick={() => requestSelectPost(post)}
								>
									<div class="post-row-meta">
										<span
											class="row-dot"
											class:row-dot--live={post.status === 'published'}
											class:row-dot--draft={post.status === 'draft'}
										></span>
										<span class="mono row-num">
											{post.issue_number ? formatIssueNumber(post.issue_number) : 'Entwurf'}
										</span>
										<span class="row-date">
											{formatGermanDate(post.published_at || post.updated_at)} · {post.author_handle}
										</span>
									</div>
									<div class="post-row-title">{post.title}</div>
									{#if selectedFolderId === 'all' && folderPath}
										<div class="post-row-folder">{folderPath}</div>
									{/if}
								</button>
							</li>
						{/each}
					{/if}
				</ul>
			</div>

			<div class="sb-bottom">
				<div class="git-box" aria-label="Git-Synchronisation">
					<div class="git-box-row">
						<span class="git-title">Git-Sync</span>
						<span
							class="git-state"
							class:git-state--ok={gitSyncStatus.configured && !gitSyncStatus.lastError}
							class:git-state--warn={!gitSyncStatus.configured}
							class:git-state--err={Boolean(gitSyncStatus.lastError)}
						>
							{#if !gitSyncStatus.configured}
								Token fehlt
							{:else if gitSyncStatus.lastError}
								Fehler
							{:else}
								Aktiv
							{/if}
						</span>
					</div>
					<div class="git-box-sub">
						<span class="mono git-repo" title={gitSyncStatus.repo || 'Nicht verbunden'}>
							{gitSyncStatus.repo || 'Kein Ziel-Repo'}
						</span>
						{#if gitSyncStatus.configured}
							<div class="git-sync-actions">
								<button
									type="button"
									class="git-sync-btn"
									title="Neue und geänderte Beiträge aus GitHub ins CMS laden"
									onclick={triggerGitPull}
									disabled={syncingGit}
								>
									{syncingGit ? '…' : 'Pull'}
								</button>
								<button
									type="button"
									class="git-sync-btn"
									title="Alle CMS-Beiträge nach GitHub schreiben"
									onclick={triggerFullGitSync}
									disabled={syncingGit}
								>
									{syncingGit ? '…' : 'Push'}
								</button>
							</div>
						{/if}
					</div>
					{#if gitSyncStatus.lastSyncAt || gitSyncStatus.webhookConfigured}
						<div class="git-last mono">
							{#if gitSyncStatus.lastSyncAt}
								Stand {formatSyncTime(gitSyncStatus.lastSyncAt)}{gitSyncStatus.lastDirection === 'pull'
									? ' · Pull'
									: gitSyncStatus.lastDirection === 'push'
										? ' · Push'
										: ''}
							{/if}
							{#if gitSyncStatus.webhookConfigured}
								{gitSyncStatus.lastSyncAt ? ' · ' : ''}Webhook aktiv
							{/if}
						</div>
					{/if}
				</div>

				<div class="sb-footer">
					<div class="sb-user">
						<div class="sb-user-name">{data.session.author_name}</div>
						<div class="sb-user-meta">Keycloak · Autor</div>
					</div>
					<div class="sb-footer-links">
						<button
							type="button"
							class="sb-theme-btn"
							aria-pressed={dark}
							aria-label={dark ? 'Helles Papier aktivieren' : 'Dunklen Modus aktivieren'}
							title={dark ? 'Hell' : 'Dunkel'}
							onclick={toggleTheme}
						>
							{dark ? 'Hell' : 'Dunkel'}
						</button>
						<a href="/" class="sb-link">Zum Blog</a>
						<form method="POST" action="/cms/auth/logout">
							<button type="submit" class="sb-logout">Abmelden</button>
						</form>
					</div>
				</div>
			</div>
		</aside>

		<main id="main-content" class="cms-workspace" aria-label="Redaktions-Editor">
			<h1 class="sr-only">Redaktion</h1>
			{#if selectedPost}
				<header class="toolbar">
					<div class="tb-left">
						<button
							type="button"
							class="tb-sidebar-btn"
							aria-expanded={sidebarOpen}
							aria-label="Beiträge und Ordner öffnen"
							onclick={() => (sidebarOpen = !sidebarOpen)}
						>
							Beiträge
						</button>

						<span
							class="status-dot"
							class:status-dot--live={selectedPost.status === 'published'}
							class:status-dot--draft={selectedPost.status === 'draft'}
						>
							{selectedPost.status === 'published' ? 'Veröffentlicht' : 'Entwurf'}
						</span>

						<div class="tb-status-live" role="status" aria-live="polite" aria-atomic="true">
							{#if errorNotice}
								<span class="notice-err" role="alert">{errorNotice}</span>
							{:else if saving}
								<span class="notice-muted">Speichert …</span>
							{:else if dirty}
								<span class="notice-dirty">Ungespeichert</span>
							{:else if statusNotice}
								<span class="notice-muted">{statusNotice}</span>
							{/if}
						</div>
					</div>

					<div class="tb-right">
						<div class="mode-toggle" role="group" aria-label="Editor-Modus">
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={editorMode === 'editor'}
								aria-pressed={editorMode === 'editor'}
								onclick={() => switchMode('editor')}
							>
								Editor
							</button>
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={editorMode === 'markdown'}
								aria-pressed={editorMode === 'markdown'}
								onclick={() => switchMode('markdown')}
							>
								Markdown
							</button>
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={editorMode === 'preview'}
								aria-pressed={editorMode === 'preview'}
								onclick={() => switchMode('preview')}
							>
								Vorschau
							</button>
						</div>

						<button
							type="button"
							class="btn btn--ghost"
							class:btn--active-ghost={detailsOpen}
							aria-expanded={detailsOpen}
							onclick={() => (detailsOpen = !detailsOpen)}
						>
							Details
							{#if detailsHasWarning}
								<span class="details-warn-dot" aria-label="Hinweis in Details"></span>
							{/if}
						</button>

						<button
							type="button"
							class="btn"
							class:btn--primary={dirty}
							class:btn--secondary={!dirty}
							onclick={() => savePost()}
							disabled={saving || (!dirty && selectedPost.status === 'published')}
							title="Speichern (Strg+S)"
						>
							{saving ? 'Speichert …' : 'Speichern'}
						</button>

						{#if selectedPost.status === 'published'}
							<a
								href="/posts/{selectedPost.slug}"
								target="_blank"
								rel="noopener noreferrer"
								class="btn"
								class:btn--primary={!dirty}
								class:btn--secondary={dirty}
							>
								Ansehen
							</a>
						{:else}
							<button
								type="button"
								class="btn"
								class:btn--primary={!dirty}
								class:btn--secondary={dirty}
								onclick={() => savePost('published')}
								disabled={saving}
							>
								Veröffentlichen
							</button>
						{/if}
					</div>
				</header>

				{#if pendingSwitch}
					<div class="guard-banner" role="alert">
						<span>
							Du hast ungespeicherte Änderungen an <strong>„{title || 'Ohne Titel'}“</strong>.
						</span>
						<div class="guard-actions">
							<button
								type="button"
								class="mini-btn mini-btn--primary"
								disabled={saving}
								onclick={() => resolvePendingSwitch('save')}
							>
								Speichern &amp; wechseln
							</button>
							<button
								type="button"
								class="mini-btn mini-btn--danger"
								onclick={() => resolvePendingSwitch('discard')}
							>
								Verwerfen
							</button>
							<button
								type="button"
								class="mini-btn"
								onclick={() => resolvePendingSwitch('cancel')}
							>
								Abbrechen
							</button>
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

				{#if detailsOpen}
					<div class="details-drawer" role="region" aria-label="Beitragsdetails">
						<div class="meta-field">
							<label for="cms-slug-input">URL-Slug</label>
							<div class="slug-box" class:slug-box--invalid={!slugValid}>
								<span class="mono slug-prefix">/posts/</span>
								<input
									id="cms-slug-input"
									class="mono slug-input"
									type="text"
									value={slug}
									aria-invalid={!slugValid}
									oninput={(e) => {
										slug = e.currentTarget.value;
										slugTouched = true;
										dirty = true;
									}}
									placeholder="artikel-slug"
								/>
							</div>
							{#if !slugValid}
								<span class="field-hint field-hint--err">
									Nur Kleinbuchstaben, Ziffern und Bindestriche.
								</span>
							{:else if publishedSlugChanged}
								<span class="field-hint field-hint--warn">
									Achtung: Neue URL bricht bestehende Links zu diesem Beitrag.
								</span>
							{/if}
						</div>

						<label class="meta-field meta-field--grow">
							<span>Titelbild</span>
							<input
								type="text"
								value={coverImage}
								oninput={(e) => {
									coverImage = e.currentTarget.value;
									dirty = true;
								}}
								placeholder="/uploads/… (optional)"
							/>
						</label>

						{#if coverImage}
							<div class="cover-preview-chip">
								<img
									src={coverImage}
									alt="Titelbild-Vorschau"
									class="cover-thumb"
									class:cover-thumb--drawing={Boolean(coverDrawingMeta)}
								/>
								{#if coverDrawingMeta?.draw_drawing_id}
									<div class="cover-draw-actions">
										<span class="cover-draw-label mono">
											Draw · {coverDrawingMeta.draw_drawing_name || 'Drawing'}
										</span>
										{#if drawStatus.configured}
											<button
												type="button"
												class="mini-btn mini-btn--primary"
												disabled={refreshingDrawUrl === coverImage}
												onclick={() =>
													coverDrawingMeta &&
													openDrawEmbedForExisting(coverDrawingMeta, 'cover-replace')}
											>
												Bearbeiten
											</button>
											<button
												type="button"
												class="mini-btn"
												disabled={refreshingDrawUrl === coverImage}
												onclick={() =>
													coverDrawingMeta &&
													void refreshDrawingSnapshot(coverDrawingMeta, 'cover-replace')}
											>
												{refreshingDrawUrl === coverImage ? '…' : 'Aktualisieren'}
											</button>
										{/if}
										<button
											type="button"
											class="mini-btn mini-btn--danger"
											onclick={() =>
												coverDrawingMeta && void unlinkDrawingSnapshot(coverDrawingMeta)}
										>
											Lösen
										</button>
									</div>
								{/if}
								<button
									type="button"
									class="mini-btn"
									onclick={() => {
										coverImage = '';
										coverCaption = '';
										dirty = true;
									}}
								>
									Entfernen
								</button>
							</div>
						{/if}

						<input
							bind:this={coverFileInput}
							type="file"
							accept="image/png,image/jpeg,image/webp,image/gif"
							hidden
							onchange={(e) => {
								const f = e.currentTarget.files?.[0];
								if (f) void uploadCoverImage(f);
								e.currentTarget.value = '';
							}}
						/>
						<button
							type="button"
							class="meta-upload-btn"
							onclick={() => coverFileInput?.click()}
							disabled={uploading}
						>
							Titelbild wählen
						</button>
						{#if drawStatus.configured}
							<button
								type="button"
								class="meta-upload-btn meta-upload-btn--draw"
								onclick={() => (drawPickerTarget = { kind: 'cover-insert' })}
							>
								Aus Draw wählen
							</button>
						{/if}

						<label class="meta-field meta-field--grow">
							<span>Bildunterschrift</span>
							<input
								type="text"
								value={coverCaption}
								oninput={(e) => {
									coverCaption = e.currentTarget.value;
									dirty = true;
								}}
								placeholder="Abb. 01 — …"
							/>
						</label>

						<div class="details-actions-end">
							{#if selectedPost.status === 'draft'}
								<a
									href="/posts/{selectedPost.slug}"
									target="_blank"
									rel="noopener noreferrer"
									class="meta-upload-btn meta-link-btn"
								>
									Entwurf ansehen
								</a>
							{:else if confirmUnpublish}
								<div class="delete-confirm">
									<button
										type="button"
										class="btn btn--secondary"
										onclick={() => savePost('draft')}
										disabled={saving}
									>
										Auf Entwurf setzen
									</button>
									<button
										type="button"
										class="btn btn--ghost"
										onclick={() => (confirmUnpublish = false)}
									>
										Abbrechen
									</button>
								</div>
							{:else}
								<button
									type="button"
									class="meta-upload-btn"
									onclick={() => {
										confirmUnpublish = true;
										confirmDelete = false;
									}}
								>
									Zurückziehen
								</button>
							{/if}

							{#if confirmDelete}
								<div class="delete-confirm">
									<button
										type="button"
										class="btn btn--danger"
										onclick={removeCurrentPost}
										disabled={saving}
									>
										Wirklich löschen
									</button>
									<button
										type="button"
										class="btn btn--ghost"
										onclick={() => (confirmDelete = false)}
									>
										Abbrechen
									</button>
								</div>
							{:else}
								<button
									type="button"
									class="meta-delete-btn"
									onclick={() => {
										confirmDelete = true;
										confirmUnpublish = false;
									}}
								>
									Beitrag löschen
								</button>
							{/if}
						</div>
					</div>
				{/if}

				<div class="canvas-scroll">
					<div class="doc-sheet">
						{#if editorMode !== 'preview'}
							<div class="doc-props">
								<label class="prop-item">
									<span class="prop-key">Ordner</span>
									<select
										class="prop-select"
										value={folderId === null ? '' : String(folderId)}
										onchange={(e) => {
											const raw = e.currentTarget.value;
											folderId = raw ? Number.parseInt(raw, 10) : null;
											dirty = true;
										}}
									>
										<option value="">Ohne Ordner</option>
										{#each folderOptions as opt (opt.id)}
											<option value={String(opt.id)}>{opt.label}</option>
										{/each}
									</select>
								</label>

								<label class="prop-item">
									<span class="prop-key">Thema</span>
									<input
										type="text"
										class="prop-input"
										value={topic}
										oninput={(e) => {
											topic = e.currentTarget.value;
											dirty = true;
										}}
										list="nyxta-topics"
										placeholder="Sicherheit"
									/>
									<datalist id="nyxta-topics">
										<option value="Sicherheit"></option>
										<option value="Infrastruktur"></option>
										<option value="Netzwerk"></option>
										<option value="Web & Tools"></option>
										<option value="Notizen"></option>
									</datalist>
								</label>

								<div class="prop-stats mono">
									{wordCount} Wörter · {readingMinutes} Min.
								</div>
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
								oninput={(e) => {
									excerpt = e.currentTarget.value;
									dirty = true;
								}}
								placeholder="Kurzbeschreibung für Startseite, RSS und KI-Index …"
								aria-label="Kurzbeschreibung"
							></textarea>

							{#if editorMode === 'editor'}
								<NotionEditor
									bind:this={notionEditorRef}
									value={bodyMd}
									docKey={selectedPost.id}
									{uploading}
									drawEnabled={drawStatus.configured}
									{drawingUploads}
									refreshingUrl={refreshingDrawUrl}
									onchange={onBodyChange}
									onUploadImage={uploadImageFile}
									onOpenDrawPicker={() => (drawPickerTarget = { kind: 'editor-insert' })}
									onEditDrawing={(meta) => openDrawEmbedForExisting(meta, 'editor-replace')}
									onRefreshDrawing={(meta) => void refreshDrawingSnapshot(meta, 'editor-replace')}
									onUnlinkDrawing={(meta) => void unlinkDrawingSnapshot(meta)}
								/>
							{:else}
								<div
									class="raw-pane"
									ondragover={(e) => e.preventDefault()}
									ondrop={handleRawDrop}
									role="region"
									aria-label="Markdown-Quelltext"
								>
									<div class="raw-head">
										<span class="mono">Markdown-Quelltext</span>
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
												class="raw-upload-btn"
												onclick={() => rawFileInput?.click()}
												disabled={uploading}
											>
												{uploading ? 'Lädt …' : 'Bild einfügen'}
											</button>
											{#if drawStatus.configured}
												<button
													type="button"
													class="raw-upload-btn raw-upload-btn--draw"
													onclick={() => (drawPickerTarget = { kind: 'raw-insert' })}
												>
													Drawing
												</button>
											{/if}
										</div>
									</div>
									<textarea
										bind:this={rawTextareaEl}
										class="body-textarea mono"
										value={bodyMd}
										oninput={(e) => onBodyChange(e.currentTarget.value)}
										placeholder="Markdown schreiben oder Bilder hineinziehen …"
										aria-label="Artikelinhalt in Markdown"
									></textarea>
								</div>
							{/if}
						{:else}
							<div class="preview-view" aria-label="Live-Vorschau">
								<div class="preview-meta">
									<span>Live-Vorschau</span>
									<span class="mono preview-issue">
										{selectedPost.issue_number
											? `Beitrag ${formatIssueNumber(selectedPost.issue_number)}`
											: 'Entwurf'}
									</span>
									<span class="topic-tag">{topic || 'Notizen'}</span>
								</div>
								<h1 class="preview-title">{title || 'Ohne Titel'}</h1>
								{#if excerpt}
									<p class="preview-deck">{excerpt}</p>
								{/if}
								{#if coverImage}
									<figure class="preview-cover" class:preview-cover--drawing={Boolean(coverDrawingMeta)}>
										<img src={coverImage} alt={coverCaption || title} />
										{#if coverCaption}
											<figcaption>{coverCaption}</figcaption>
										{/if}
									</figure>
								{/if}
								{#if previewError}
									<p class="notice-err" role="alert">{previewError}</p>
								{:else if previewLoading}
									<p class="notice-muted">Vorschau wird gerendert …</p>
								{:else}
									<div class="prose" bind:this={previewProseEl}>
										{@html previewHtml}
									</div>
								{/if}
							</div>
						{/if}
					</div>
				</div>
			{:else}
				<div class="cms-empty">
					<button
						type="button"
						class="tb-sidebar-btn"
						aria-expanded={sidebarOpen}
						onclick={() => (sidebarOpen = !sidebarOpen)}
					>
						Beiträge öffnen
					</button>
					<h2>Noch kein Beitrag ausgewählt</h2>
					<p>Lege links einen neuen Entwurf an oder wähle einen Ordner, um zu schreiben.</p>
					<button type="button" class="btn btn--primary" onclick={requestCreateNewPost}>
						Ersten Beitrag anlegen
					</button>
				</div>
			{/if}
		</main>
	</div>
</div>

{#if drawPickerTarget && drawStatus.configured && drawStatus.publicUrl}
	<DrawPickerModal
		drawPublicUrl={drawStatus.publicUrl}
		targetLabel={drawTargetLabel(drawPickerTarget)}
		onClose={() => (drawPickerTarget = null)}
		onImportSnapshot={(snapshot) => drawPickerTarget && applyDrawingSnapshot(drawPickerTarget, snapshot)}
		onOpenEmbed={openDrawEmbedForNewOrPick}
	/>
{/if}

{#if drawEmbedSession && drawStatus.configured && drawStatus.publicUrl}
	<DrawEmbedModal
		drawPublicUrl={drawStatus.publicUrl}
		drawingId={drawEmbedSession.drawingId}
		drawingName={drawEmbedSession.drawingName}
		drawingSpace={drawEmbedSession.drawingSpace}
		confirmLabel={drawEmbedConfirmLabel(drawEmbedSession.target)}
		canUnlink={drawEmbedSession.target.kind === 'editor-replace' ||
			drawEmbedSession.target.kind === 'cover-replace'}
		onClose={() => (drawEmbedSession = null)}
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
	}

	.cms-sidebar {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		min-height: 0;
		background-color: var(--bg-subtle);
		border-right: 1px solid var(--line-hairline);
	}

	.sb-top {
		padding: 16px 14px 12px;
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-height: 0;
		flex: 1;
		overflow: hidden;
	}

	.sb-brand {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.sb-brand-link {
		display: inline-flex;
		align-items: center;
		gap: 10px;
	}

	.sb-brand-right {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	.sb-brand-tag {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.sb-close-mobile {
		display: none;
		width: 28px;
		height: 28px;
		align-items: center;
		justify-content: center;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 16px;
		line-height: 1;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.sb-backdrop {
		display: none;
	}

	.sb-search {
		width: 100%;
		height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12.5px;
		color: var(--ink-primary);
	}

	.folder-section {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding-bottom: 10px;
		border-bottom: 1px solid var(--line-hairline);
		max-height: 36%;
		overflow-y: auto;
	}

	.folder-section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 2px;
	}

	.folder-section-title {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.folder-add-btn {
		border: 0;
		min-height: 24px;
		padding: 2px 8px;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
		cursor: pointer;
	}

	.folder-add-btn:hover {
		background-color: var(--accent-soft);
	}

	.folder-create-form {
		display: flex;
		align-items: center;
		gap: 4px;
	}

	.folder-create-input {
		flex: 1;
		min-width: 0;
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--accent);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12px;
	}

	.folder-create-ok,
	.folder-create-cancel {
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 11px;
		cursor: pointer;
	}

	.folder-create-ok {
		border-color: var(--accent);
		color: var(--accent);
		font-weight: 500;
	}

	.folder-delete-confirm {
		padding: 8px 10px;
		border: 1px solid var(--status-danger);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		display: flex;
		flex-direction: column;
		gap: 6px;
		font-size: 12px;
		color: var(--ink-primary);
	}

	.folder-delete-btns {
		display: flex;
		gap: 6px;
	}

	.mini-btn {
		min-height: 26px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.mini-btn--primary {
		border-color: var(--accent);
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.mini-btn--danger {
		border-color: var(--status-danger);
		color: var(--status-danger);
		background-color: var(--bg-page);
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
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 5px 8px;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12.5px;
		color: var(--ink-secondary);
		cursor: pointer;
		text-align: left;
	}

	.ft-special:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.ft-special--active {
		background-color: var(--bg-page);
		border-color: var(--line-hairline);
		color: var(--accent);
		font-weight: 500;
	}

	.ft-special--drop {
		background-color: var(--accent-soft);
		border-color: var(--accent);
	}

	.ft-special-count {
		font-size: 11px;
		color: var(--ink-muted);
	}

	.posts-section-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		padding: 0 2px;
	}

	.posts-section-title {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.posts-drag-hint {
		flex: none;
		font-size: 10.5px;
		color: var(--ink-muted);
	}

	.filter-tabs {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 3px;
		padding: 3px;
		border-radius: var(--radius-sm);
		background-color: var(--bg-raised);
	}

	.filter-tab {
		border: 0;
		padding: 5px 4px;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 11.5px;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.filter-tab--active {
		background-color: var(--bg-page);
		color: var(--ink-primary);
		font-weight: 500;
	}

	.post-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
		overflow-y: auto;
		min-height: 0;
		flex: 1;
	}

	.post-list-empty {
		padding: 14px 8px;
		font-size: 12px;
		color: var(--ink-muted);
	}

	.post-row {
		width: 100%;
		text-align: left;
		padding: 9px 10px;
		border-radius: var(--radius-sm);
		border: 1px solid transparent;
		background: transparent;
		cursor: pointer;
		display: flex;
		flex-direction: column;
		gap: 3px;
		position: relative;
	}

	.post-row:hover {
		background-color: var(--bg-raised);
	}

	.post-row--active {
		background-color: var(--bg-page);
		border-color: var(--line-hairline);
		padding-left: 12px;
	}

	.post-row--active::before {
		content: '';
		position: absolute;
		left: 0;
		top: 6px;
		bottom: 6px;
		width: 2px;
		background-color: var(--accent);
	}

	.post-row-meta {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 11px;
		color: var(--ink-muted);
	}

	.row-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		flex: none;
	}

	.row-dot--live {
		background-color: var(--status-live);
	}

	.row-dot--draft {
		background-color: var(--status-draft);
	}

	.row-num {
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.row-date {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.post-row-title {
		font-size: 13px;
		font-weight: 500;
		line-height: 1.32;
		color: var(--ink-primary);
		display: -webkit-box;
		line-clamp: 2;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.post-row-folder {
		font-size: 11px;
		color: var(--ink-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sb-bottom {
		border-top: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.git-box {
		padding: 10px 14px;
		border-bottom: 1px solid var(--line-hairline);
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.git-box-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 11.5px;
	}

	.git-title {
		font-weight: 600;
		color: var(--ink-primary);
	}

	.git-state {
		font-size: 11px;
		font-weight: 500;
	}

	.git-state--ok {
		color: var(--status-live);
	}

	.git-state--warn {
		color: var(--status-draft);
	}

	.git-state--err {
		color: var(--status-danger);
	}

	.git-box-sub {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.git-repo {
		min-width: 0;
		font-size: 11px;
		color: var(--ink-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.git-sync-actions {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.git-sync-btn {
		flex: none;
		height: 26px;
		padding: 0 8px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 11px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.git-sync-btn:hover:not(:disabled) {
		border-color: var(--accent);
		color: var(--accent);
	}

	.git-last {
		font-size: 10.5px;
		color: var(--ink-muted);
	}

	.sb-footer {
		padding: 12px 14px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}

	.sb-user-name {
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-primary);
	}

	.sb-user-meta {
		font-size: 11px;
		color: var(--ink-muted);
	}

	.sb-footer-links {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
	}

	.sb-theme-btn {
		min-height: 24px;
		padding: 0 6px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 11px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.sb-theme-btn:hover {
		border-color: var(--accent);
		color: var(--accent);
	}

	.sb-link {
		color: var(--ink-secondary);
		min-height: 24px;
		display: inline-flex;
		align-items: center;
	}

	.sb-link:hover {
		color: var(--accent);
	}

	.sb-logout {
		border: 0;
		min-height: 24px;
		padding: 0 2px;
		background: none;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.sb-logout:hover {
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
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--space-3);
		padding: 10px 20px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	.tb-left,
	.tb-right {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
	}

	.tb-sidebar-btn {
		display: none;
		height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.tb-status-live {
		display: inline-flex;
		align-items: center;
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

	.details-warn-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background-color: var(--status-draft);
	}

	.guard-banner {
		flex: none;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 10px 20px;
		background-color: var(--bg-subtle);
		border-bottom: 1px solid var(--status-draft);
		font-size: 12.5px;
		color: var(--ink-primary);
	}

	.guard-banner--info {
		border-bottom-color: var(--accent);
	}

	.guard-actions {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.mode-toggle {
		display: inline-flex;
		padding: 2px;
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		border: 1px solid var(--line-hairline);
	}

	.mode-btn {
		height: 28px;
		padding: 0 10px;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12px;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.mode-btn--active {
		background-color: var(--bg-page);
		color: var(--ink-primary);
		font-weight: 500;
	}

	.btn--active-ghost {
		border-color: var(--accent);
		color: var(--accent);
		background-color: var(--accent-soft);
	}

	.details-drawer {
		flex: none;
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 12px;
		padding: 12px 20px;
		background-color: var(--bg-subtle);
		border-bottom: 1px solid var(--line-hairline);
	}

	.meta-field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 11px;
		color: var(--ink-muted);
	}

	.meta-field--grow {
		flex: 1;
		min-width: 180px;
	}

	.meta-field input {
		height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12.5px;
		color: var(--ink-primary);
	}

	.slug-box {
		display: inline-flex;
		align-items: center;
		height: 32px;
		padding: 0 8px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
	}

	.slug-box:focus-within {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.slug-box--invalid {
		border-color: var(--status-danger);
	}

	.slug-prefix {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.slug-box .slug-input {
		border: 0;
		height: 28px;
		padding: 0 4px;
		width: 190px;
		outline: none;
	}

	.field-hint {
		font-size: 11px;
		line-height: 1.35;
	}

	.field-hint--err {
		color: var(--status-danger);
	}

	.field-hint--warn {
		color: var(--status-draft);
	}

	.cover-preview-chip {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		height: 32px;
		padding: 2px 6px 2px 2px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
	}

	.cover-thumb {
		width: 42px;
		height: 26px;
		object-fit: cover;
		border-radius: var(--radius-xs);
		display: block;
	}

	.details-actions-end {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-left: auto;
	}

	.meta-link-btn {
		display: inline-flex;
		align-items: center;
	}

	.meta-upload-btn {
		height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.meta-upload-btn:hover:not(:disabled) {
		border-color: var(--accent);
		color: var(--accent);
	}

	.meta-delete-btn {
		height: 32px;
		padding: 0 10px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		font-size: 12px;
		color: var(--status-danger);
		cursor: pointer;
	}

	.meta-delete-btn:hover {
		border-color: var(--status-danger);
		background-color: var(--bg-page);
	}

	.delete-confirm {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	/* Document Canvas */
	.canvas-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 28px 32px 64px;
	}

	.doc-sheet {
		max-width: 820px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.doc-props {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 14px;
		padding-bottom: 12px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.prop-item {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
	}

	.prop-key {
		color: var(--ink-muted);
	}

	.prop-select,
	.prop-input {
		height: 30px;
		padding: 0 8px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		font-size: 12.5px;
		color: var(--ink-primary);
	}

	.prop-input {
		width: 148px;
	}

	.prop-stats {
		margin-left: auto;
		font-size: 11.5px;
		color: var(--ink-muted);
	}

	.title-input {
		width: 100%;
		border: 0;
		padding: 6px 0 0;
		resize: none;
		overflow: hidden;
		background: transparent;
		font-family: var(--font-display);
		font-size: clamp(26px, 3vw, 36px);
		font-weight: 600;
		line-height: 1.15;
		letter-spacing: -0.025em;
		color: var(--ink-primary);
		outline: none;
	}

	.excerpt-input {
		width: 100%;
		border: 0;
		padding: 0 0 6px;
		resize: none;
		overflow: hidden;
		background: transparent;
		font-family: var(--font-serif);
		font-size: 18px;
		line-height: 1.5;
		color: var(--ink-secondary);
		outline: none;
	}

	.raw-pane {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		overflow: hidden;
	}

	.raw-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		color: var(--ink-muted);
	}

	.raw-upload-btn {
		height: 26px;
		padding: 0 10px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 11.5px;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.body-textarea {
		width: 100%;
		min-height: 520px;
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

	/* Preview Mode */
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
		align-items: center;
		gap: var(--space-3);
		font-size: 12px;
		color: var(--ink-muted);
	}

	.preview-issue {
		color: var(--accent);
		font-weight: 500;
	}

	.preview-title {
		font-family: var(--font-display);
		font-size: clamp(28px, 3.2vw, 38px);
		font-weight: 600;
		line-height: 1.12;
		letter-spacing: -0.025em;
	}

	.preview-deck {
		font-family: var(--font-serif);
		font-size: 19px;
		line-height: 1.56;
		color: var(--ink-secondary);
	}

	.preview-cover img {
		display: block;
		width: 100%;
		height: auto;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
	}

	.preview-cover figcaption {
		margin-top: var(--space-2);
		font-size: 12px;
		color: var(--ink-muted);
	}

	.cms-empty {
		margin: auto;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-4);
		padding: var(--space-8);
		color: var(--ink-secondary);
	}

	.cms-empty h2 {
		font-size: 22px;
		color: var(--ink-primary);
	}

	.sb-search:focus-visible,
	.folder-add-btn:focus-visible,
	.ft-special:focus-visible,
	.filter-tab:focus-visible,
	.post-row:focus-visible,
	.git-sync-btn:focus-visible,
	.mode-btn:focus-visible,
	.prop-select:focus-visible,
	.prop-input:focus-visible,
	.title-input:focus-visible,
	.excerpt-input:focus-visible,
	.body-textarea:focus-visible,
	.meta-upload-btn:focus-visible,
	.meta-delete-btn:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.meta-upload-btn--draw,
	.raw-upload-btn--draw {
		border-color: var(--accent);
		color: var(--accent);
	}

	.raw-head-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.cover-thumb--drawing {
		object-fit: contain;
		padding: 4px;
		background-color: var(--bg-page);
	}

	:global(:root[data-theme='dark']) .cover-thumb--drawing {
		background-color: transparent;
		filter: invert(93%) hue-rotate(180deg);
	}

	.cover-draw-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.cover-draw-label {
		font-size: 11px;
		color: var(--accent);
	}

	.preview-cover--drawing img {
		object-fit: contain;
		padding: var(--space-5);
		background-color: var(--bg-page);
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
	}

	:global(:root[data-theme='dark']) .preview-cover--drawing img {
		background-color: transparent;
		border-color: transparent;
		filter: invert(93%) hue-rotate(180deg);
	}

	@media (hover: none), (pointer: coarse) {
		.posts-drag-hint {
			display: none;
		}
	}

	@media (max-width: 960px) {
		.cms-shell {
			grid-template-columns: 1fr;
			position: relative;
		}
		.tb-sidebar-btn,
		.sb-close-mobile {
			display: inline-flex;
			align-items: center;
		}
		.sb-backdrop {
			display: block;
			position: fixed;
			inset: 0;
			z-index: 44;
			border: 0;
			background-color: rgba(16, 18, 22, 0.42);
			cursor: pointer;
		}
		.cms-sidebar {
			position: fixed;
			top: 0;
			bottom: 0;
			left: 0;
			z-index: 45;
			width: min(320px, 88vw);
			transform: translateX(-100%);
			transition: transform 180ms var(--ease);
			box-shadow: var(--shadow-popover);
		}
		.cms-sidebar--open {
			transform: translateX(0);
		}
		.canvas-scroll {
			padding: 20px 16px 48px;
		}
	}
</style>
