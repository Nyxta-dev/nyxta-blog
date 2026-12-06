<script lang="ts">
	import { untrack } from 'svelte';
	import type { Post } from '$lib/server/db';
	import { attachCodeCopy } from '$lib/copyCode';
	import { formatGermanDate, formatIssueNumber, slugify } from '$lib/slug';

	let { data } = $props();

	const initialData = untrack(() => ({
		posts: [...data.posts],
		selectedId: data.initialSelectedId,
		previewHtml: data.initialPreviewHtml || ''
	}));

	let posts = $state<Post[]>(initialData.posts);
	let selectedId = $state<number | null>(initialData.selectedId);
	let filter = $state<'all' | 'draft' | 'published'>('all');
	let viewMode = $state<'split' | 'write' | 'preview'>('split');

	// Editor working fields
	let title = $state('');
	let slug = $state('');
	let slugTouched = $state(false);
	let excerpt = $state('');
	let topic = $state('Sicherheit');
	let coverImage = $state('');
	let coverCaption = $state('');
	let bodyMd = $state('');
	let previewHtml = $state(initialData.previewHtml);

	let saving = $state(false);
	let uploading = $state(false);
	let dirty = $state(false);
	let statusNotice = $state('');
	let errorNotice = $state('');
	let confirmDelete = $state(false);

	let textareaEl: HTMLTextAreaElement | undefined = $state();
	let previewProseEl: HTMLElement | undefined = $state();
	let inlineFileInput: HTMLInputElement | undefined = $state();
	let coverFileInput: HTMLInputElement | undefined = $state();
	let previewTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		const el = previewProseEl;
		if (!el) return;
		return attachCodeCopy(el);
	});

	const selectedPost = $derived(posts.find((p) => p.id === selectedId) ?? null);

	const counts = $derived({
		all: posts.length,
		draft: posts.filter((p) => p.status === 'draft').length,
		published: posts.filter((p) => p.status === 'published').length
	});

	const filteredPosts = $derived(
		posts.filter((p) => (filter === 'all' ? true : p.status === filter))
	);

	function loadPostIntoEditor(post: Post | null, keepPreview = false) {
		if (!post) {
			title = '';
			slug = '';
			excerpt = '';
			topic = 'Notizen';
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
		coverImage = post.cover_image || '';
		coverCaption = post.cover_caption || '';
		bodyMd = post.body_md;
		dirty = false;
		confirmDelete = false;
		errorNotice = '';
		if (!keepPreview) {
			refreshPreview(post.body_md);
		}
	}

	// Initialize editor from initial post once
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

	function schedulePreview(markdown: string) {
		if (previewTimer) clearTimeout(previewTimer);
		previewTimer = setTimeout(() => {
			refreshPreview(markdown);
		}, 180);
	}

	function onTitleInput(value: string) {
		title = value;
		if (!slugTouched) {
			slug = slugify(value);
		}
		dirty = true;
	}

	function onBodyInput(value: string) {
		bodyMd = value;
		dirty = true;
		schedulePreview(value);
	}

	async function createNewPost() {
		saving = true;
		errorNotice = '';
		try {
			const res = await fetch('/api/posts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title: 'Neuer Entwurf',
					excerpt: '',
					topic: 'Notizen',
					body_md: '',
					status: 'draft'
				})
			});
			if (!res.ok) throw new Error('Beitrag konnte nicht angelegt werden.');
			const { post } = (await res.json()) as { post: Post };
			posts = [post, ...posts];
			filter = 'all';
			loadPostIntoEditor(post);
			slugTouched = false;
			statusNotice = 'Neuer Entwurf angelegt';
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
			const { post } = (await res.json()) as { post: Post };
			posts = posts.map((p) => (p.id === post.id ? post : p));
			slug = post.slug;
			dirty = false;
			statusNotice =
				targetStatus === 'published'
					? 'Veröffentlicht'
					: targetStatus === 'draft'
						? 'Auf Entwurf gesetzt'
						: 'Gespeichert';
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Fehler beim Speichern';
		} finally {
			saving = false;
		}
	}

	async function removeCurrentPost() {
		if (!selectedPost) return;
		saving = true;
		errorNotice = '';
		try {
			const res = await fetch(`/api/posts/${selectedPost.id}`, { method: 'DELETE' });
			if (!res.ok) throw new Error('Löschen fehlgeschlagen');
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

	async function uploadImageFile(file: File, target: 'inline' | 'cover') {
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
			if (target === 'cover') {
				coverImage = out.url;
				dirty = true;
				statusNotice = `Titelbild hochgeladen (${out.filename})`;
			} else {
				const alt = out.filename.replace(/\.[^.]+$/, '');
				insertSnippet(`\n![${alt}](${out.url})\n`);
				statusNotice = `Bild eingefügt (${out.filename})`;
			}
		} catch (e) {
			errorNotice = e instanceof Error ? e.message : 'Bild-Upload fehlgeschlagen';
		} finally {
			uploading = false;
		}
	}

	function insertSnippet(before: string, after = '') {
		const el = textareaEl;
		if (!el) {
			onBodyInput(bodyMd + before + after);
			return;
		}
		const start = el.selectionStart;
		const end = el.selectionEnd;
		const selected = bodyMd.slice(start, end);
		const next = bodyMd.slice(0, start) + before + selected + after + bodyMd.slice(end);
		onBodyInput(next);
		requestAnimationFrame(() => {
			el.focus();
			const cursor = start + before.length + selected.length;
			el.setSelectionRange(cursor, cursor);
		});
	}

	function handleKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
			e.preventDefault();
			savePost();
		}
	}

	function handleDrop(e: DragEvent) {
		const file = e.dataTransfer?.files?.[0];
		if (file && file.type.startsWith('image/')) {
			e.preventDefault();
			uploadImageFile(file, 'inline');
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
		<aside class="cms-sidebar" aria-label="Beitragsliste">
			<div class="sb-top">
				<div class="sb-brand">
					<a href="/" class="sb-brand-link">
						<svg width="20" height="20" viewBox="0 0 22 22" fill="none" aria-hidden="true">
							<rect x="1" y="1" width="20" height="20" rx="2" stroke="currentColor" stroke-width="1.75" />
							<path
								d="M6.5 15.5V6.5L15.5 15.5V6.5"
								stroke="var(--accent)"
								stroke-width="2"
								stroke-linecap="square"
								stroke-linejoin="miter"
							/>
						</svg>
						<span class="sb-brand-name">nyxta.dev</span>
					</a>
					<span class="sb-brand-tag">Redaktion</span>
				</div>

				<button type="button" class="btn btn--primary btn--block" onclick={createNewPost} disabled={saving}>
					Neuer Beitrag
				</button>

				<div class="filter-tabs" role="tablist" aria-label="Beiträge filtern">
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
					{#each filteredPosts as post (post.id)}
						<li>
							<button
								type="button"
								class="post-row"
								class:post-row--active={post.id === selectedId}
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
							</button>
						</li>
					{/each}
				</ul>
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
		</aside>

		<section class="cms-workspace" aria-label="Markdown-Editor">
			{#if selectedPost}
				<header class="toolbar">
					<div class="tb-left">
						<label class="slug-wrap" aria-label="URL-Slug">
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
						</label>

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
							<span class="notice-muted">Ungespeicherte Änderungen</span>
						{:else if statusNotice}
							<span class="notice-muted">{statusNotice}</span>
						{/if}
					</div>

					<div class="tb-right">
						<div class="mode-toggle" role="group" aria-label="Editor-Ansicht">
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={viewMode === 'split'}
								onclick={() => (viewMode = 'split')}
							>
								Teilen
							</button>
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={viewMode === 'write'}
								onclick={() => (viewMode = 'write')}
							>
								Schreiben
							</button>
							<button
								type="button"
								class="mode-btn"
								class:mode-btn--active={viewMode === 'preview'}
								onclick={() => (viewMode = 'preview')}
							>
								Vorschau
							</button>
						</div>

						<input
							bind:this={inlineFileInput}
							type="file"
							accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
							hidden
							onchange={(e) => {
								const f = e.currentTarget.files?.[0];
								if (f) uploadImageFile(f, 'inline');
								e.currentTarget.value = '';
							}}
						/>
						<button
							type="button"
							class="btn btn--ghost"
							onclick={() => inlineFileInput?.click()}
							disabled={uploading}
						>
							{uploading ? 'Lädt …' : 'Bild'}
						</button>

						<button type="button" class="btn btn--secondary" onclick={() => savePost()} disabled={saving}>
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

				<div class="meta-strip">
					<label class="meta-field">
						<span>Thema</span>
						<input
							type="text"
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
						accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
						hidden
						onchange={(e) => {
							const f = e.currentTarget.files?.[0];
							if (f) uploadImageFile(f, 'cover');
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
							<button type="button" class="btn btn--danger" onclick={removeCurrentPost} disabled={saving}>
								Wirklich löschen
							</button>
							<button type="button" class="btn btn--ghost" onclick={() => (confirmDelete = false)}>
								Abbrechen
							</button>
						</div>
					{:else}
						<button type="button" class="meta-delete-btn" onclick={() => (confirmDelete = true)}>
							Löschen
						</button>
					{/if}
				</div>

				<div class="split-body" class:split-body--single={viewMode !== 'split'}>
					{#if viewMode === 'split' || viewMode === 'write'}
						<div class="md-pane" ondragover={(e) => e.preventDefault()} ondrop={handleDrop} role="region" aria-label="Markdown-Eingabe">
							<div class="fmt-bar">
								<span class="fmt-label">Markdown</span>
								<button type="button" class="fmt-chip" onclick={() => insertSnippet('\n## ', '')}>H2</button>
								<button type="button" class="fmt-chip" onclick={() => insertSnippet('**', '**')}>Fett</button>
								<button type="button" class="fmt-chip" onclick={() => insertSnippet('\n```bash:befehl\n', '\n```\n')}>Code</button>
								<button type="button" class="fmt-chip" onclick={() => insertSnippet('\n> ', '')}>Zitat</button>
								<button type="button" class="fmt-chip" onclick={() => insertSnippet('[Linktext](https://', ')')}>Link</button>
								<button type="button" class="fmt-chip" onclick={() => inlineFileInput?.click()}>Bild</button>
							</div>

							<textarea
								class="title-input"
								rows="2"
								value={title}
								oninput={(e) => onTitleInput(e.currentTarget.value)}
								placeholder="Titel des Beitrags"
								aria-label="Beitragstitel"
							></textarea>

							<textarea
								class="excerpt-input"
								rows="2"
								value={excerpt}
								oninput={(e) => {
									excerpt = e.currentTarget.value;
									dirty = true;
								}}
								placeholder="Kurzbeschreibung (erscheint auf der Startseite und im RSS-Feed)"
								aria-label="Kurzbeschreibung"
							></textarea>

							<hr class="pane-rule" />

							<textarea
								bind:this={textareaEl}
								class="body-textarea mono"
								value={bodyMd}
								oninput={(e) => onBodyInput(e.currentTarget.value)}
								placeholder="Schreibe in Markdown … Bilder einfach per Drag & Drop hineinziehen."
								aria-label="Artikelinhalt in Markdown"
							></textarea>
						</div>
					{/if}

					{#if viewMode === 'split' || viewMode === 'preview'}
						<div class="preview-pane" aria-label="Live-Vorschau">
							<div class="preview-meta">
								<span>Live-Vorschau</span>
								<span class="mono preview-issue">
									{selectedPost.issue_number ? `Ausgabe ${formatIssueNumber(selectedPost.issue_number)}` : 'Entwurf'}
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
			{:else}
				<div class="cms-empty">
					<h2>Noch kein Beitrag ausgewählt</h2>
					<p>Lege links einen neuen Entwurf an, um zu schreiben.</p>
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
		grid-template-columns: 280px minmax(0, 1fr);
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
		padding: 18px 16px 16px;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-height: 0;
		flex: 1;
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

	.sb-brand-name {
		font-size: 16px;
		font-weight: 600;
	}

	.sb-brand-tag {
		font-size: 12px;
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
		padding: 5px 6px;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12px;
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
		gap: 6px;
		overflow-y: auto;
		min-height: 0;
	}

	.post-row {
		width: 100%;
		text-align: left;
		padding: 10px 12px;
		border-radius: var(--radius-sm);
		border: 1px solid transparent;
		background: transparent;
		cursor: pointer;
		display: flex;
		flex-direction: column;
		gap: 4px;
		position: relative;
	}

	.post-row:hover {
		background-color: var(--bg-raised);
	}

	.post-row--active {
		background-color: var(--bg-page);
		border-color: var(--line-hairline);
		padding-left: 14px;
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
		font-size: 11px;
		color: var(--accent);
	}

	.row-date {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.post-row-title {
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
		line-height: 1.35;
	}

	.sb-footer {
		padding: 14px 16px;
		border-top: 1px solid var(--line-hairline);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}

	.sb-user-name {
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
	}

	.sb-user-meta {
		font-size: 11px;
		color: var(--ink-muted);
	}

	.sb-footer-links {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 4px;
	}

	.sb-link {
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
	}

	.sb-logout {
		border: 0;
		padding: 0;
		background: none;
		font-size: 11px;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.sb-logout:hover {
		color: var(--ink-primary);
	}

	/* Right workspace */
	.cms-workspace {
		min-width: 0;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}

	.toolbar {
		min-height: 56px;
		padding: 8px 20px;
		border-bottom: 1px solid var(--line-hairline);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.toolbar :global(.btn) {
		height: 32px;
		padding: 0 12px;
	}

	.tb-left,
	.tb-right {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.slug-wrap {
		display: inline-flex;
		align-items: center;
		padding: 0 8px;
		height: 30px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.slug-prefix {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.slug-input {
		border: 0;
		background: transparent;
		font-size: 12px;
		color: var(--ink-primary);
		width: 170px;
	}

	.slug-input:focus {
		outline: none;
	}

	.notice-muted {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.notice-err {
		font-size: 12px;
		color: var(--status-danger);
	}

	.mode-toggle {
		display: inline-flex;
		padding: 3px;
		gap: 2px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.mode-btn {
		border: 0;
		padding: 4px 10px;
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

	.meta-strip {
		padding: 10px 24px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-4);
	}

	.meta-field {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		color: var(--ink-muted);
		white-space: nowrap;
	}

	.meta-field--grow {
		flex: 1 1 200px;
	}

	.meta-field input {
		height: 28px;
		padding: 0 10px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 12px;
		color: var(--ink-primary);
		width: 100%;
		min-width: 110px;
	}

	.meta-upload-btn,
	.meta-delete-btn {
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		border-radius: var(--radius-sm);
		height: 28px;
		padding: 0 10px;
		font-size: 12px;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.meta-upload-btn:hover {
		color: var(--ink-primary);
		border-color: var(--ink-muted);
	}

	.meta-delete-btn {
		color: var(--status-danger);
	}

	.delete-confirm {
		display: inline-flex;
		gap: 6px;
	}

	.split-body {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: 1fr 1fr;
	}

	.split-body--single {
		grid-template-columns: 1fr;
	}

	.md-pane {
		min-height: 0;
		padding: 24px 32px;
		display: flex;
		flex-direction: column;
		gap: 14px;
		border-right: 1px solid var(--line-hairline);
		overflow-y: auto;
	}

	.fmt-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.fmt-label {
		font-size: 12px;
		color: var(--ink-muted);
		margin-right: 4px;
	}

	.fmt-chip {
		padding: 4px 8px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.fmt-chip:hover {
		color: var(--ink-primary);
		border-color: var(--ink-muted);
	}

	.title-input {
		border: 0;
		padding: 0;
		resize: none;
		background: transparent;
		font-family: var(--font-display);
		font-size: 26px;
		font-weight: 600;
		line-height: 1.2;
		letter-spacing: -0.02em;
		color: var(--ink-primary);
	}

	.title-input:focus {
		outline: none;
	}

	.excerpt-input {
		border: 0;
		padding: 0;
		resize: none;
		background: transparent;
		font-family: var(--font-display);
		font-size: 14px;
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.excerpt-input:focus {
		outline: none;
	}

	.pane-rule {
		margin: 0;
		border: 0;
		border-top: 1px solid var(--line-hairline);
	}

	.body-textarea {
		flex: 1;
		min-height: 360px;
		border: 0;
		padding: 0;
		resize: none;
		background: transparent;
		font-size: 13px;
		line-height: 1.7;
		color: var(--ink-primary);
	}

	.body-textarea:focus {
		outline: none;
	}

	.preview-pane {
		min-height: 0;
		padding: 28px 40px 64px;
		overflow-y: auto;
	}

	.preview-meta {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 12px;
		color: var(--ink-muted);
		margin-bottom: var(--space-4);
	}

	.preview-issue {
		color: var(--accent);
	}

	.preview-title {
		font-size: 32px;
		font-weight: 600;
		line-height: 1.15;
		letter-spacing: -0.02em;
		margin-bottom: var(--space-4);
	}

	.preview-deck {
		font-family: var(--font-serif);
		font-size: 18px;
		line-height: 1.55;
		color: var(--ink-secondary);
		margin-bottom: var(--space-6);
	}

	.preview-cover {
		margin-bottom: var(--space-6);
	}

	.preview-cover img {
		display: block;
		width: 100%;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
	}

	.preview-cover figcaption {
		margin-top: 6px;
		font-size: 12px;
		color: var(--ink-muted);
	}

	.cms-empty {
		margin: auto;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-3);
	}

	@media (max-width: 1024px) {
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
		.split-body {
			grid-template-columns: 1fr;
		}
		.md-pane {
			border-right: 0;
			border-bottom: 1px solid var(--line-hairline);
		}
	}
</style>
