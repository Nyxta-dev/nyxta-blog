<script lang="ts">
	import { untrack } from 'svelte';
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
	import { attachCodeCopy } from '#lib/copyCode';
	import { formatGermanDate, formatIssueNumber, slugify } from '#lib/slug';

	let { data } = $props();

	const initialData = untrack(() => ({
		posts: [...data.posts],
		folders: [...data.folders],
		gitSync: { ...data.gitSync },
		selectedId: data.initialSelectedId,
		previewHtml: data.initialPreviewHtml || ''
	}));

	let posts = $state<Post[]>(initialData.posts);
	let folders = $state<Folder[]>(initialData.folders);
	let gitSyncStatus = $state<GitSyncStatus>(initialData.gitSync);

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
			.replace(/[#>*_`[\]()-]/g, ' ')
			.trim();
		return plain ? plain.split(/\s+/).length : 0;
	});

	const readingMinutes = $derived(Math.max(1, Math.round(wordCount / 210)));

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

	function loadPostIntoEditor(post: Post | null, keepPreview = false) {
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
		confirmDelete = false;
		errorNotice = '';
		if (!keepPreview && editorMode === 'preview') {
			void refreshPreview(post.body_md);
		}
	}

	if (initialData.selectedId) {
		const initial = initialData.posts.find((p) => p.id === initialData.selectedId) ?? null;
		if (initial) {
			loadPostIntoEditor(initial, true);
		}
	}

	async function refreshPreview(markdown: string) {
		try {
			const res = await fetch('/api/preview', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ markdown })
			});
			if (res.ok) {
				const out = (await res.json()) as { html: string };
				previewHtml = out.html;
			}
		} catch {}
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

	async function savePost(targetStatus?: 'draft' | 'published') {
		if (!selectedPost) return;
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
				const err = await res.text();
				throw new Error(err || 'Speichern fehlgeschlagen');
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
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Fehler beim Speichern';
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
		const snippet = `\n![${alt}](${out.url})\n`;
		const el = rawTextareaEl;
		if (!el) {
			onBodyChange(bodyMd + snippet);
			return;
		}
		const start = el.selectionStart;
		const end = el.selectionEnd;
		onBodyChange(bodyMd.slice(0, start) + snippet + bodyMd.slice(end));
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
			const res = await fetch('/api/git-sync', { method: 'POST' });
			if (!res.ok) throw new Error('Git-Sync fehlgeschlagen');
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
				statusNotice = `Git-Sync: ${out.syncedCount} aktualisiert, ${out.unchangedCount} unverändert`;
			}
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Git-Sync fehlgeschlagen';
		} finally {
			syncingGit = false;
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
			e.preventDefault();
			void savePost();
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

<svelte:window onkeydown={handleKeydown} />

<svelte:head>
	<title>Redaktion — nyxta.dev</title>
</svelte:head>

<div class="cms-root">
	<div class="sig-rule" aria-hidden="true"></div>
	<div class="cms-shell">
		<aside class="cms-sidebar" aria-label="Ordner und Beiträge">
			<div class="sb-top">
				<div class="sb-brand">
					<a href="/" class="sb-brand-link" aria-label="nyxta.dev Startseite">
						<NyxtaLogo size="xs" decorative />
					</a>
					<span class="sb-brand-tag">Redaktion</span>
				</div>

				<button
					type="button"
					class="btn btn--primary btn--block"
					onclick={createNewPost}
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
								bind:value={newRootFolderName}
								placeholder="Ordnername …"
								aria-label="Neuer Ordnername"
							/>
							<button type="submit" class="folder-create-ok">OK</button>
							<button
								type="button"
								class="folder-create-cancel"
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

				<div class="filter-tabs" role="tablist" aria-label="Status filtern">
					<button
						type="button"
						role="tab"
						aria-selected={filter === 'all'}
						class="filter-tab"
						class:filter-tab--active={filter === 'all'}
						onclick={() => (filter = 'all')}
					>
						Alle {counts.all}
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={filter === 'draft'}
						class="filter-tab"
						class:filter-tab--active={filter === 'draft'}
						onclick={() => (filter = 'draft')}
					>
						Entwürfe {counts.draft}
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={filter === 'published'}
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
									draggable="true"
									ondragstart={(e) => {
										e.dataTransfer?.setData('application/x-nyxta-post-id', String(post.id));
										if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
									}}
									ondragend={() => (dragOverFolderId = null)}
									onclick={() => loadPostIntoEditor(post)}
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
							<button
								type="button"
								class="git-sync-btn"
								onclick={triggerFullGitSync}
								disabled={syncingGit}
							>
								{syncingGit ? 'Sync …' : 'Sync'}
							</button>
						{/if}
					</div>
					{#if gitSyncStatus.lastSyncAt}
						<div class="git-last mono">Stand {formatSyncTime(gitSyncStatus.lastSyncAt)}</div>
					{/if}
				</div>

				<div class="sb-footer">
					<div class="sb-user">
						<div class="sb-user-name">{data.session.author_name}</div>
						<div class="sb-user-meta">
							{data.session.auth_source === 'oidc' ? 'Keycloak' : 'Lokal'} · Autor
						</div>
					</div>
					<div class="sb-footer-links">
						<a href="/" class="sb-link">Zum Blog</a>
						<form method="POST" action="/cms/auth/logout">
							<button type="submit" class="sb-logout">Abmelden</button>
						</form>
					</div>
				</div>
			</div>
		</aside>

		<section class="cms-workspace" aria-label="Redaktions-Editor">
			{#if selectedPost}
				<header class="toolbar">
					<div class="tb-left">
						<span class="tb-breadcrumb" title={currentPostFolderLabel}>
							{currentPostFolderLabel}
						</span>

						<span
							class="status-dot"
							class:status-dot--live={selectedPost.status === 'published'}
							class:status-dot--draft={selectedPost.status === 'draft'}
						>
							{selectedPost.status === 'published' ? 'Veröffentlicht' : 'Entwurf'}
						</span>

						{#if errorNotice}
							<span class="notice-err" role="alert">{errorNotice}</span>
						{:else if dirty}
							<span class="notice-muted">Ungespeichert</span>
						{:else if statusNotice}
							<span class="notice-muted">{statusNotice}</span>
						{/if}
					</div>

					<div class="tb-right">
						<div class="mode-toggle" role="group" aria-label="Editor-Modus">
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={editorMode === 'editor'}
								onclick={() => switchMode('editor')}
							>
								Editor
							</button>
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={editorMode === 'markdown'}
								onclick={() => switchMode('markdown')}
							>
								Markdown
							</button>
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={editorMode === 'preview'}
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
						</button>

						<button
							type="button"
							class="btn btn--secondary"
							onclick={() => savePost()}
							disabled={saving}
						>
							Speichern
						</button>

						{#if selectedPost.status === 'published'}
							<button
								type="button"
								class="btn btn--ghost"
								onclick={() => savePost('draft')}
								disabled={saving}
							>
								Zurückziehen
							</button>
							<a href="/posts/{selectedPost.slug}" target="_blank" class="btn btn--primary">
								Ansehen
							</a>
						{:else}
							<button
								type="button"
								class="btn btn--primary"
								onclick={() => savePost('published')}
								disabled={saving}
							>
								Veröffentlichen
							</button>
						{/if}
					</div>
				</header>

				{#if detailsOpen}
					<div class="details-drawer" role="region" aria-label="Beitragsdetails">
						<label class="meta-field">
							<span>URL-Slug</span>
							<div class="slug-box">
								<span class="mono slug-prefix">/posts/</span>
								<input
									class="mono slug-input"
									type="text"
									value={slug}
									oninput={(e) => {
										slug = e.currentTarget.value;
										slugTouched = true;
										dirty = true;
									}}
									placeholder="artikel-slug"
								/>
							</div>
						</label>

						<label class="meta-field meta-field--grow">
							<span>Titelbild</span>
							<input
								type="text"
								value={coverImage}
								oninput={(e) => {
									coverImage = e.currentTarget.value;
									dirty = true;
								}}
								placeholder="/uploads/… (leer = Standard-Grafik)"
							/>
						</label>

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
								<button type="button" class="btn btn--ghost" onclick={() => (confirmDelete = false)}>
									Abbrechen
								</button>
							</div>
						{:else}
							<button type="button" class="meta-delete-btn" onclick={() => (confirmDelete = true)}>
								Beitrag löschen
							</button>
						{/if}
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
									value={bodyMd}
									docKey={selectedPost.id}
									{uploading}
									onchange={onBodyChange}
									onUploadImage={uploadImageFile}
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
											? `Ausgabe ${formatIssueNumber(selectedPost.issue_number)}`
											: 'Entwurf'}
									</span>
									<span class="topic-tag">{topic || 'Notizen'}</span>
								</div>
								<h1 class="preview-title">{title || 'Ohne Titel'}</h1>
								{#if excerpt}
									<p class="preview-deck">{excerpt}</p>
								{/if}
								{#if coverImage}
									<figure class="preview-cover">
										<img src={coverImage} alt={coverCaption || title} />
										{#if coverCaption}
											<figcaption>{coverCaption}</figcaption>
										{/if}
									</figure>
								{/if}
								<div class="prose" bind:this={previewProseEl}>
									{@html previewHtml}
								</div>
							</div>
						{/if}
					</div>
				</div>
			{:else}
				<div class="cms-empty">
					<h2>Noch kein Beitrag ausgewählt</h2>
					<p>Lege links einen neuen Entwurf an oder wähle einen Ordner, um zu schreiben.</p>
					<button type="button" class="btn btn--primary" onclick={createNewPost}>
						Ersten Beitrag anlegen
					</button>
				</div>
			{/if}
		</section>
	</div>
</div>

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

	.sb-brand-tag {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.sb-search {
		width: 100%;
		height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line-hairline);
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
		padding: 2px 6px;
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
		height: 24px;
		padding: 0 8px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		font-size: 11px;
		cursor: pointer;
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
		font-size: 11px;
		color: var(--ink-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.git-sync-btn {
		flex: none;
		height: 22px;
		padding: 0 8px;
		border: 1px solid var(--line-hairline);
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
		gap: 10px;
		font-size: 12px;
	}

	.sb-link {
		color: var(--ink-secondary);
	}

	.sb-link:hover {
		color: var(--accent);
	}

	.sb-logout {
		border: 0;
		padding: 0;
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

	.tb-breadcrumb {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		padding: 3px 8px;
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		border: 1px solid var(--line-hairline);
		max-width: 240px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.notice-muted {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.notice-err {
		font-size: 12px;
		font-weight: 500;
		color: var(--status-danger);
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
		border: 1px solid var(--line-hairline);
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
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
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

	.meta-upload-btn {
		height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line-hairline);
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
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--line-hairline);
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
		font-size: 13.5px;
		line-height: 1.65;
		color: var(--ink-primary);
		outline: none;
	}

	/* Preview Mode */
	.preview-view {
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

	@media (max-width: 960px) {
		.cms-root {
			height: auto;
			min-height: 100dvh;
			overflow: visible;
		}
		.cms-shell {
			grid-template-columns: 1fr;
		}
		.cms-sidebar {
			border-right: 0;
			border-bottom: 1px solid var(--line-hairline);
		}
		.canvas-scroll {
			padding: 20px 16px 48px;
		}
	}
</style>
