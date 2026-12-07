<script lang="ts">
	import type { Post } from '#lib/server/db';
	import type { DrawUploadMetaClient } from '#lib/drawTypes';
	import { formatGermanDate, formatIssueNumber, slugify } from '#lib/slug';
	import { MAX_TAGS_PER_POST, normalizeSingleTag, normalizeTags } from '#lib/tags';

	let {
		post,
		currentTitle = '',
		slug,
		slugValid,
		publishedSlugChanged,
		folderId,
		folderOptions,
		topic,
		tags,
		tagSuggestions = [],
		coverImage,
		coverCaption,
		coverDrawingMeta,
		drawConfigured,
		refreshingDrawUrl,
		uploading,
		saving,
		confirmDelete,
		confirmUnpublish,
		onClose,
		onSlugChange,
		onFolderChange,
		onTopicChange,
		onTagsChange,
		onCoverImageChange,
		onCoverCaptionChange,
		onClearCover,
		onUploadCoverFile,
		onPickCoverFromDraw,
		onEditCoverDrawing,
		onCropCoverDrawing,
		onRefreshCoverDrawing,
		onUnlinkCoverDrawing,
		onRequestUnpublish,
		onCancelUnpublish,
		onConfirmUnpublish,
		onRequestDelete,
		onCancelDelete,
		onConfirmDelete
	}: {
		post: Post;
		currentTitle?: string;
		slug: string;
		slugValid: boolean;
		publishedSlugChanged: boolean;
		folderId: number | null;
		folderOptions: { id: number; label: string }[];
		topic: string;
		tags: string[];
		tagSuggestions?: string[];
		coverImage: string;
		coverCaption: string;
		coverDrawingMeta: DrawUploadMetaClient | null;
		drawConfigured: boolean;
		refreshingDrawUrl: string | null;
		uploading: boolean;
		saving: boolean;
		confirmDelete: boolean;
		confirmUnpublish: boolean;
		onClose: () => void;
		onSlugChange: (val: string) => void;
		onFolderChange: (id: number | null) => void;
		onTopicChange: (val: string) => void;
		onTagsChange: (next: string[]) => void;
		onCoverImageChange: (val: string) => void;
		onCoverCaptionChange: (val: string) => void;
		onClearCover: () => void;
		onUploadCoverFile: (file: File) => void;
		onPickCoverFromDraw: () => void;
		onEditCoverDrawing: (meta: DrawUploadMetaClient) => void;
		onCropCoverDrawing: (meta: DrawUploadMetaClient) => void;
		onRefreshCoverDrawing: (meta: DrawUploadMetaClient) => void;
		onUnlinkCoverDrawing: (meta: DrawUploadMetaClient) => void;
		onRequestUnpublish: () => void;
		onCancelUnpublish: () => void;
		onConfirmUnpublish: () => void;
		onRequestDelete: () => void;
		onCancelDelete: () => void;
		onConfirmDelete: () => void;
	} = $props();

	let coverFileInput: HTMLInputElement | undefined = $state();
	let manualUrlOpen = $state(false);
	let tagDraft = $state('');
	let coverDragOver = $state(false);
	let copiedUrl = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	const generatedSlug = $derived(slugify(currentTitle || post.title || ''));
	const canRegenerateSlug = $derived(
		Boolean(generatedSlug) && generatedSlug !== slug.trim()
	);

	async function copyPublicUrl() {
		const targetSlug = (slug || post.slug || '').trim();
		if (!targetSlug || typeof navigator === 'undefined' || !navigator.clipboard) return;
		const fullUrl =
			typeof window !== 'undefined'
				? `${window.location.origin}/posts/${targetSlug}`
				: `/posts/${targetSlug}`;
		try {
			await navigator.clipboard.writeText(fullUrl);
			copiedUrl = true;
			if (copyTimer) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				copiedUrl = false;
			}, 1800);
		} catch {}
	}

	function handleCoverDrop(e: DragEvent) {
		e.preventDefault();
		coverDragOver = false;
		const file = e.dataTransfer?.files?.[0];
		if (file && file.type.startsWith('image/')) {
			onUploadCoverFile(file);
		}
	}

	const availableSuggestions = $derived.by(() => {
		const activeLower = new Set(tags.map((t) => t.toLowerCase()));
		return tagSuggestions.filter((t) => !activeLower.has(t.toLowerCase())).slice(0, 10);
	});

	function addTagValue(raw: string) {
		const parts = raw.split(/[,;]/);
		const additions: string[] = [];
		for (const part of parts) {
			const clean = normalizeSingleTag(part);
			if (clean) additions.push(clean);
		}
		if (additions.length === 0) return;
		const next = normalizeTags([...tags, ...additions]);
		onTagsChange(next);
	}

	function commitTagDraft() {
		if (!tagDraft.trim()) return;
		addTagValue(tagDraft);
		tagDraft = '';
	}

	function removeTag(target: string) {
		onTagsChange(tags.filter((t) => t !== target));
	}
</script>

<aside class="inspector" aria-label="Beitragsdetails">
	<header class="ins-head">
		<h2 class="ins-title">Beitragsdetails</h2>
		<button
			type="button"
			class="ins-close"
			aria-label="Beitragsdetails schließen"
			onclick={onClose}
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
	</header>

	<div class="ins-scroll">
		<section class="ins-section ins-section--meta" aria-label="Beitragsinformationen">
			<dl class="ins-meta-grid">
				<div class="ins-meta-item">
					<dt>Status</dt>
					<dd class="tabular">
						{post.status === 'published'
							? `Live${post.issue_number ? ` · ${formatIssueNumber(post.issue_number)}` : ''}`
							: 'Entwurf'}
					</dd>
				</div>
				<div class="ins-meta-item">
					<dt>Autor</dt>
					<dd>{post.author_name}</dd>
				</div>
				<div class="ins-meta-item">
					<dt>{post.published_at ? 'Veröffentlicht' : 'Erstellt'}</dt>
					<dd class="tabular">{formatGermanDate(post.published_at || post.created_at)}</dd>
				</div>
				<div class="ins-meta-item">
					<dt>Aktualisiert</dt>
					<dd class="tabular">{formatGermanDate(post.updated_at)}</dd>
				</div>
			</dl>
		</section>

		<section class="ins-section">
			<h3 class="ins-section-title">Einordnung &amp; Adresse</h3>

			<div class="ins-field">
				<label for="ins-folder">Ordner</label>
				<select
					id="ins-folder"
					class="ins-control"
					value={folderId === null ? '' : String(folderId)}
					onchange={(e) => {
						const raw = e.currentTarget.value;
						onFolderChange(raw ? Number.parseInt(raw, 10) : null);
					}}
				>
					<option value="">Ohne Ordner</option>
					{#each folderOptions as opt (opt.id)}
						<option value={String(opt.id)}>{opt.label}</option>
					{/each}
				</select>
			</div>

			<div class="ins-field">
				<label for="ins-topic">Thema</label>
				<input
					id="ins-topic"
					type="text"
					class="ins-control"
					value={topic}
					oninput={(e) => onTopicChange(e.currentTarget.value)}
					list="nyxta-topics"
					placeholder="z. B. Sicherheit"
				/>
			</div>

			<div class="ins-field">
				<label for="ins-tags">Tags / Labels</label>
				<div class="tag-editor-box">
					{#each tags as tag (tag)}
						<span class="ins-tag-chip">
							<span>{tag}</span>
							<button
								type="button"
								class="ins-tag-remove"
								aria-label="Tag {tag} entfernen"
								onclick={() => removeTag(tag)}
							>
								×
							</button>
						</span>
					{/each}
					{#if tags.length < MAX_TAGS_PER_POST}
						<input
							id="ins-tags"
							type="text"
							class="ins-tag-input"
							bind:value={tagDraft}
							placeholder={tags.length === 0 ? 'ISMS, SIEM, SOC …' : 'Tag hinzufügen …'}
							onkeydown={(e) => {
								if (e.key === 'Enter' || e.key === ',') {
									e.preventDefault();
									commitTagDraft();
								} else if (e.key === 'Backspace' && !tagDraft && tags.length > 0) {
									removeTag(tags[tags.length - 1]);
								}
							}}
							onblur={commitTagDraft}
						/>
					{/if}
				</div>
				{#if availableSuggestions.length > 0 && tags.length < MAX_TAGS_PER_POST}
					<div class="ins-tag-suggestions" aria-label="Tag-Vorschläge">
						{#each availableSuggestions as suggestion (suggestion)}
							<button
								type="button"
								class="ins-tag-suggest"
								onclick={() => addTagValue(suggestion)}
							>
								+ {suggestion}
							</button>
						{/each}
					</div>
				{/if}
			</div>

			<div class="ins-field">
				<div class="ins-field-head">
					<label for="cms-slug-input">URL-Slug</label>
					<div class="ins-field-actions">
						{#if canRegenerateSlug}
							<button
								type="button"
								class="ins-text-btn"
								title="Slug aus aktuellem Titel erzeugen"
								onclick={() => onSlugChange(generatedSlug)}
							>
								Aus Titel
							</button>
						{/if}
						<button
							type="button"
							class="ins-text-btn"
							class:ins-text-btn--ok={copiedUrl}
							disabled={!slug.trim() && !post.slug}
							onclick={() => void copyPublicUrl()}
						>
							{copiedUrl ? 'Kopiert' : 'URL kopieren'}
						</button>
					</div>
				</div>
				<div class="slug-box" class:slug-box--invalid={!slugValid}>
					<span class="slug-prefix">/posts/</span>
					<input
						id="cms-slug-input"
						class="slug-input"
						type="text"
						value={slug}
						aria-invalid={!slugValid}
						oninput={(e) => onSlugChange(e.currentTarget.value)}
						placeholder="artikel-slug"
					/>
				</div>
				{#if !slugValid}
					<p class="ins-hint ins-hint--err" role="alert">
						Nur Kleinbuchstaben, Ziffern und Bindestriche.
					</p>
				{:else if publishedSlugChanged}
					<p class="ins-hint ins-hint--warn">
						Neue URL bricht bestehende Links zu diesem Beitrag.
					</p>
				{/if}
			</div>
		</section>

		<section class="ins-section">
			<div class="ins-section-head">
				<h3 class="ins-section-title">Titelbild</h3>
				{#if coverImage}
					<button type="button" class="ins-text-btn ins-text-btn--danger" onclick={onClearCover}>
						Entfernen
					</button>
				{/if}
			</div>

			{#if coverImage}
				<div class="cover-preview" class:cover-preview--drawing={Boolean(coverDrawingMeta)}>
					<img src={coverImage} alt="Titelbild-Vorschau" class="cover-preview-img" />
				</div>

				{#if coverDrawingMeta?.draw_drawing_id}
					<div class="cover-draw-bar">
						<div class="cover-draw-meta">
							<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path
									d="M11.5 2.5l2 2-7.5 7.5-3 .75.75-3L11.5 2.5Z"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-linejoin="round"
								/>
							</svg>
							<span class="cover-draw-name" title={coverDrawingMeta.draw_drawing_name || 'Drawing'}>
								{coverDrawingMeta.draw_drawing_name || 'Drawing'}
							</span>
							<span class="cover-draw-space">
								{coverDrawingMeta.draw_space === 'team' ? 'Team' : 'Private'}
							</span>
							{#if coverDrawingMeta.draw_crop}
								<span class="cover-draw-crop">Ausschnitt</span>
							{/if}
						</div>
						<div class="cover-draw-btns">
							{#if drawConfigured}
								<button
									type="button"
									class="ins-btn ins-btn--accent"
									disabled={refreshingDrawUrl === coverImage}
									onclick={() => coverDrawingMeta && onEditCoverDrawing(coverDrawingMeta)}
								>
									Bearbeiten
								</button>
								<button
									type="button"
									class="ins-btn"
									disabled={refreshingDrawUrl === coverImage}
									onclick={() => coverDrawingMeta && onCropCoverDrawing(coverDrawingMeta)}
								>
									{coverDrawingMeta.draw_crop ? 'Ausschnitt' : 'Zuschneiden'}
								</button>
								<button
									type="button"
									class="ins-btn"
									disabled={refreshingDrawUrl === coverImage}
									onclick={() => coverDrawingMeta && onRefreshCoverDrawing(coverDrawingMeta)}
								>
									{refreshingDrawUrl === coverImage ? 'Lädt …' : 'Aktualisieren'}
								</button>
							{/if}
							<button
								type="button"
								class="ins-btn ins-btn--danger"
								onclick={() => coverDrawingMeta && onUnlinkCoverDrawing(coverDrawingMeta)}
							>
								Lösen
							</button>
						</div>
					</div>
				{/if}
			{:else}
				<button
					type="button"
					class="cover-empty"
					class:cover-empty--drag={coverDragOver}
					disabled={uploading}
					onclick={() => coverFileInput?.click()}
					ondragover={(e) => {
						e.preventDefault();
						coverDragOver = true;
					}}
					ondragleave={() => (coverDragOver = false)}
					ondrop={handleCoverDrop}
				>
					<svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
						<rect
							x="2.5"
							y="3.5"
							width="15"
							height="13"
							rx="2"
							stroke="currentColor"
							stroke-width="1.4"
						/>
						<circle cx="7" cy="8" r="1.4" fill="currentColor" />
						<path
							d="M3.5 14l4-4 3 3 2.2-2.2L16.5 14"
							stroke="currentColor"
							stroke-width="1.4"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
					<span>{coverDragOver ? 'Bild hier ablegen' : 'Bild wählen oder ablegen'}</span>
				</button>
			{/if}

			<input
				bind:this={coverFileInput}
				type="file"
				accept="image/png,image/jpeg,image/webp,image/gif"
				hidden
				onchange={(e) => {
					const f = e.currentTarget.files?.[0];
					if (f) onUploadCoverFile(f);
					e.currentTarget.value = '';
				}}
			/>

			<div class="cover-actions">
				<button
					type="button"
					class="ins-btn"
					onclick={() => coverFileInput?.click()}
					disabled={uploading}
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M8 10.5V3M5 5.5L8 2.5l3 3M2.5 11.5v1a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
					{uploading ? 'Lädt …' : 'Hochladen'}
				</button>

				{#if drawConfigured}
					<button type="button" class="ins-btn ins-btn--accent" onclick={onPickCoverFromDraw}>
						<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M11.5 2.5l2 2-7.5 7.5-3 .75.75-3L11.5 2.5Z"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-linejoin="round"
							/>
						</svg>
						Aus Draw
					</button>
				{/if}
			</div>

			<div class="ins-field">
				<label for="ins-cover-caption">Bildunterschrift</label>
				<input
					id="ins-cover-caption"
					type="text"
					class="ins-control"
					value={coverCaption}
					oninput={(e) => onCoverCaptionChange(e.currentTarget.value)}
					placeholder="Abb. 01 — … (optional)"
				/>
			</div>

			<button
				type="button"
				class="ins-disclosure-btn"
				aria-expanded={manualUrlOpen}
				onclick={() => (manualUrlOpen = !manualUrlOpen)}
			>
				<svg
					width="12"
					height="12"
					viewBox="0 0 12 12"
					fill="none"
					class="ins-chevron"
					class:ins-chevron--open={manualUrlOpen}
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
				Bild-URL direkt eingeben
			</button>

			{#if manualUrlOpen}
				<div class="ins-field">
					<label for="ins-cover-url" class="sr-only">Titelbild-URL</label>
					<input
						id="ins-cover-url"
						type="text"
						class="ins-control ins-control--mono"
						value={coverImage}
						oninput={(e) => onCoverImageChange(e.currentTarget.value)}
						placeholder="/uploads/…"
					/>
				</div>
			{/if}
		</section>

		<section class="ins-section">
			<h3 class="ins-section-title">Veröffentlichung</h3>

			{#if post.status === 'draft'}
				<a
					href="/posts/{post.slug}"
					target="_blank"
					rel="noopener noreferrer"
					class="ins-btn ins-btn--full"
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M9.5 2.5h4v4M13.5 2.5L7.5 8.5M6.5 4h-3a1 1 0 0 0-1 1v7.5a1 1 0 0 0 1 1H11a1 1 0 0 0 1-1v-3"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
					Entwurf im Browser ansehen
				</a>
			{:else if confirmUnpublish}
				<div class="ins-confirm-box" role="alert">
					<p>Beitrag von der Startseite nehmen und wieder als Entwurf führen?</p>
					<div class="ins-confirm-btns">
						<button
							type="button"
							class="ins-btn ins-btn--strong"
							onclick={onConfirmUnpublish}
							disabled={saving}
						>
							Auf Entwurf setzen
						</button>
						<button type="button" class="ins-btn" onclick={onCancelUnpublish}>Abbrechen</button>
					</div>
				</div>
			{:else}
				<button type="button" class="ins-btn ins-btn--full" onclick={onRequestUnpublish}>
					Auf Entwurf zurückziehen
				</button>
			{/if}
		</section>

		<section class="ins-section ins-section--danger">
			<h3 class="ins-section-title">Gefahrenzone</h3>
			{#if confirmDelete}
				<div class="ins-confirm-box ins-confirm-box--danger" role="alert">
					<p>Diesen Beitrag unwiderruflich aus CMS und Git-Sync löschen?</p>
					<div class="ins-confirm-btns">
						<button
							type="button"
							class="ins-btn ins-btn--danger-solid"
							onclick={onConfirmDelete}
							disabled={saving}
						>
							Endgültig löschen
						</button>
						<button type="button" class="ins-btn" onclick={onCancelDelete}>Abbrechen</button>
					</div>
				</div>
			{:else}
				<button type="button" class="ins-btn ins-btn--danger ins-btn--full" onclick={onRequestDelete}>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M3 4.5h10M6 4.5V3a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 .5.5v1.5M4.5 4.5l.6 8.2a1 1 0 0 0 1 .8h3.8a1 1 0 0 0 1-.8l.6-8.2"
							stroke="currentColor"
							stroke-width="1.4"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
					Beitrag löschen
				</button>
			{/if}
		</section>
	</div>
</aside>

<style>
	.inspector {
		display: flex;
		flex-direction: column;
		min-height: 0;
		width: 320px;
		background-color: var(--bg-subtle);
		border-left: 1px solid var(--line-hairline);
	}

	.ins-head {
		flex: none;
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		border-bottom: 1px solid var(--line-hairline);
	}

	.ins-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.ins-close {
		width: 28px;
		height: 28px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--ink-muted);
		cursor: pointer;
		transition:
			background-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.ins-close:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.ins-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		scrollbar-width: thin;
		scrollbar-color: var(--line-hairline) transparent;
	}

	.ins-section {
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 12px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.ins-section:last-child {
		border-bottom: 0;
	}

	.ins-section--meta {
		padding: 12px 16px;
		background-color: var(--bg-page);
	}

	.ins-meta-grid {
		margin: 0;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px 12px;
	}

	.ins-meta-item {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.ins-meta-item dt {
		font-size: 11px;
		font-weight: 500;
		color: var(--ink-muted);
	}

	.ins-meta-item dd {
		margin: 0;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ins-section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.ins-section-title {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.ins-field {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.ins-field-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.ins-field-actions {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	.ins-field label {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.ins-control {
		width: 100%;
		height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
		transition: border-color 140ms var(--ease);
	}

	.ins-control:hover {
		border-color: var(--ink-secondary);
	}

	.ins-control--mono {
		font-family: var(--font-mono);
		font-size: 12px;
	}

	.tag-editor-box {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 5px;
		min-height: 36px;
		padding: 5px 8px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
	}

	.tag-editor-box:focus-within {
		border-color: var(--accent);
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.ins-tag-chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		height: 24px;
		padding: 0 4px 0 8px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--accent);
		background-color: var(--accent-soft);
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
	}

	.ins-tag-remove {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 15px;
		height: 15px;
		border: 0;
		border-radius: 2px;
		background: transparent;
		color: inherit;
		font-size: 13px;
		line-height: 1;
		cursor: pointer;
	}

	.ins-tag-remove:hover {
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.ins-tag-input {
		flex: 1 1 80px;
		min-width: 72px;
		height: 22px;
		border: 0;
		background: transparent;
		font-size: 12.5px;
		color: var(--ink-primary);
		outline: none;
	}

	.ins-tag-suggestions {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-top: 2px;
	}

	.ins-tag-suggest {
		height: 24px;
		padding: 0 8px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 11.5px;
		color: var(--ink-secondary);
		cursor: pointer;
		transition:
			border-color 120ms var(--ease),
			color 120ms var(--ease),
			background-color 120ms var(--ease);
	}

	.ins-tag-suggest:hover {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.slug-box {
		display: flex;
		align-items: center;
		height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		transition: border-color 140ms var(--ease);
	}

	.slug-box:hover {
		border-color: var(--ink-secondary);
	}

	.slug-box:focus-within {
		border-color: var(--accent);
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.slug-box--invalid {
		border-color: var(--status-danger);
	}

	.slug-prefix {
		flex: none;
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--ink-muted);
		user-select: none;
	}

	.slug-input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--ink-primary);
		outline: none;
		padding: 0 0 0 2px;
	}

	.ins-hint {
		font-size: 12px;
		line-height: 1.4;
	}

	.ins-hint--err {
		color: var(--status-danger);
	}

	.ins-hint--warn {
		color: var(--status-draft);
	}

	.cover-preview {
		aspect-ratio: 16 / 9;
		width: 100%;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		overflow: hidden;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.cover-preview-img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.cover-preview--drawing {
		padding: 12px;
	}

	.cover-preview--drawing .cover-preview-img {
		object-fit: contain;
	}

	:global(:root[data-theme='dark']) .cover-preview--drawing .cover-preview-img {
		filter: invert(93%) hue-rotate(180deg);
	}

	.cover-empty {
		aspect-ratio: 16 / 9;
		width: 100%;
		padding: 12px;
		border-radius: var(--radius-md);
		border: 1px dashed var(--line-control);
		background-color: var(--bg-page);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		font-size: 12.5px;
		color: var(--ink-secondary);
		cursor: pointer;
		transition:
			border-color 140ms var(--ease),
			background-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.cover-empty:hover:not(:disabled),
	.cover-empty--drag {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.cover-empty:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.cover-draw-bar {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	.cover-draw-meta {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--accent);
		min-width: 0;
	}

	.cover-draw-name {
		flex: 1;
		min-width: 0;
		font-weight: 500;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.cover-draw-space {
		flex: none;
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		font-size: 12px;
		color: var(--ink-muted);
	}

	.cover-draw-crop {
		flex: none;
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		background-color: var(--accent-soft);
		border: 1px solid var(--accent);
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
	}

	.cover-draw-btns {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.cover-actions {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
		gap: 8px;
	}

	.ins-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
		white-space: nowrap;
		transition:
			background-color 140ms var(--ease),
			border-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.ins-btn:hover:not(:disabled) {
		background-color: var(--bg-raised);
		border-color: var(--ink-secondary);
	}

	.ins-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.ins-btn--full {
		width: 100%;
	}

	.ins-btn--accent {
		border-color: var(--accent);
		color: var(--accent);
	}

	.ins-btn--accent:hover:not(:disabled) {
		background-color: var(--accent-soft);
		border-color: var(--accent);
	}

	.ins-btn--strong {
		background-color: var(--ink-primary);
		border-color: var(--ink-primary);
		color: var(--bg-page);
	}

	.ins-btn--danger {
		border-color: var(--status-danger);
		color: var(--status-danger);
	}

	.ins-btn--danger:hover:not(:disabled) {
		background-color: var(--bg-raised);
		border-color: var(--status-danger);
	}

	.ins-btn--danger-solid {
		background-color: var(--status-danger);
		border-color: var(--status-danger);
		color: var(--on-danger);
	}

	.ins-btn--danger-solid:hover:not(:disabled) {
		opacity: 0.92;
	}

	.ins-text-btn {
		border: 0;
		padding: 2px 4px;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-muted);
		cursor: pointer;
		transition: color 120ms var(--ease);
	}

	.ins-text-btn:hover:not(:disabled) {
		color: var(--accent);
	}

	.ins-text-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.ins-text-btn--ok {
		color: var(--status-live);
	}

	.ins-text-btn--danger:hover:not(:disabled) {
		color: var(--status-danger);
	}

	.ins-disclosure-btn {
		align-self: flex-start;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 2px 0;
		border: 0;
		background: transparent;
		font-size: 12px;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.ins-disclosure-btn:hover {
		color: var(--ink-primary);
	}

	.ins-chevron {
		transition: transform 140ms var(--ease);
	}

	.ins-chevron--open {
		transform: rotate(90deg);
	}

	.ins-confirm-box {
		padding: 12px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-control);
		background-color: var(--bg-page);
		display: flex;
		flex-direction: column;
		gap: 10px;
		font-size: 13px;
		line-height: 1.45;
		color: var(--ink-primary);
	}

	.ins-confirm-box--danger {
		border-color: var(--status-danger);
	}

	.ins-confirm-btns {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.ins-close:focus-visible,
	.ins-control:focus-visible,
	.ins-btn:focus-visible,
	.ins-text-btn:focus-visible,
	.ins-disclosure-btn:focus-visible,
	.cover-empty:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 1180px) {
		.inspector {
			position: fixed;
			top: 0;
			right: 0;
			bottom: 0;
			z-index: 46;
			width: min(340px, 90vw);
			box-shadow: var(--shadow-popover);
		}
	}
</style>
