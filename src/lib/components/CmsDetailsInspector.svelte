<script lang="ts">
	import CoverImage from '#lib/components/CoverImage.svelte';
	import type { Post, TopicRecord } from '#lib/server/db';
	import type { ArticleStatsSummary } from '#lib/analyticsTypes';
	import type { DrawUploadMetaClient } from '#lib/drawTypes';
	import {
		excerptHints,
		findSameTag,
		MAX_RELATED,
		relatedProblem,
		slugHints
	} from '#lib/metadataRules';
	import type { FieldSuggestion, MetadataSuggestions } from '#lib/metadataSuggestions';
	import { formatGermanDate, formatIssueNumber, slugify } from '#lib/slug';
	import {
		MAX_SOURCES,
		SOURCE_FORMAT,
		sourceHints,
		sourceUrlKey,
		sourceUrls
	} from '#lib/sources';
	import { MAX_TAGS_PER_POST, normalizeSingleTag, normalizeTags } from '#lib/tags';
	import {
		AI_ASSIST_LEVELS,
		CONTENT_STATUSES,
		CONTENT_TYPES,
		KNOWN_LICENSES,
		SECTION_CONFIGS,
		contentUrlForItem,
		hasUpdateDraft,
		isReviewOverdue,
		normalizeMitreIds,
		normalizeSlugList,
		normalizeStringList,
		statusLabel,
		type AiAssistLevel,
		type ContentMeta,
		type ContentStatus,
		type ContentType
	} from '#lib/contentModel';

	let {
		post,
		currentTitle = '',
		excerpt,
		knownSlugs,
		onExcerptChange,
		slug,
		slugValid,
		publishedSlugChanged,
		folderId,
		folderOptions,
		topic,
		configuredTopics = [],
		tags,
		tagSuggestions = [],
		metadataSuggestions = null,
		suggestingMetadata = false,
		metadataNotice = '',
		onSuggestMetadata,
		onMetadataSuggestionsChange,
		contentType,
		contentStatus,
		reviewedAt,
		reviewInterval,
		license,
		related,
		sources,
		aiAssist,
		meta,
		coverImage,
		coverCaption,
		coverDrawingMeta,
		drawConfigured,
		refreshingDrawUrl,
		uploading,
		saving,
		confirmDelete,
		confirmUnpublish,
		confirmDiscardDraft = false,
		articleStats = null,
		articleStatsStatus = 'loading',
		onRefreshArticleStats,
		onClose,
		onOpenTopicsManager,
		onSlugChange,
		onRemoveOldSlug,
		onFolderChange,
		onTopicChange,
		onTagsChange,
		onTypeChange,
		onStatusChange,
		onReviewedAtChange,
		onReviewIntervalChange,
		onLicenseChange,
		onRelatedChange,
		onSourcesChange,
		onAiAssistChange,
		onMetaChange,
		onUploadDownloadFile,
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
		onRequestDiscardDraft,
		onCancelDiscardDraft,
		onConfirmDiscardDraft,
		onRequestDelete,
		onCancelDelete,
		onConfirmDelete
	}: {
		post: Post;
		currentTitle?: string;
		excerpt: string;
		knownSlugs: ReadonlySet<string>;
		onExcerptChange: (val: string) => void;
		slug: string;
		slugValid: boolean;
		publishedSlugChanged: boolean;
		folderId: number | null;
		folderOptions: { id: number; label: string }[];
		topic: string;
		configuredTopics?: TopicRecord[];
		tags: string[];
		tagSuggestions?: string[];
		metadataSuggestions?: MetadataSuggestions | null;
		suggestingMetadata?: boolean;
		metadataNotice?: string;
		/** Missing when Claude is not configured. */
		onSuggestMetadata?: () => void;
		onMetadataSuggestionsChange?: (next: MetadataSuggestions) => void;
		contentType: ContentType;
		contentStatus: ContentStatus;
		reviewedAt: string;
		reviewInterval: string;
		license: string;
		related: string[];
		sources: string[];
		aiAssist: AiAssistLevel | '';
		meta: ContentMeta;
		coverImage: string;
		coverCaption: string;
		coverDrawingMeta: DrawUploadMetaClient | null;
		drawConfigured: boolean;
		refreshingDrawUrl: string | null;
		uploading: boolean;
		saving: boolean;
		confirmDelete: boolean;
		confirmUnpublish: boolean;
		confirmDiscardDraft?: boolean;
		articleStats?: ArticleStatsSummary | null;
		articleStatsStatus?: 'loading' | 'ready' | 'not_configured' | 'missing_credentials' | 'error';
		onRefreshArticleStats?: () => void;
		onClose: () => void;
		onOpenTopicsManager: () => void;
		onSlugChange: (val: string) => void;
		onRemoveOldSlug: (oldSlug: string) => void;
		onFolderChange: (id: number | null) => void;
		onTopicChange: (val: string) => void;
		onTagsChange: (next: string[]) => void;
		onTypeChange: (val: ContentType) => void;
		onStatusChange: (val: ContentStatus) => void;
		onReviewedAtChange: (val: string) => void;
		onReviewIntervalChange: (val: string) => void;
		onLicenseChange: (val: string) => void;
		onRelatedChange: (next: string[]) => void;
		onSourcesChange: (next: string[]) => void;
		onAiAssistChange: (val: AiAssistLevel | '') => void;
		onMetaChange: (next: ContentMeta) => void;
		onUploadDownloadFile: (file: File) => void;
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
		onRequestDiscardDraft?: () => void;
		onCancelDiscardDraft?: () => void;
		onConfirmDiscardDraft?: () => void;
		onRequestDelete: () => void;
		onCancelDelete: () => void;
		onConfirmDelete: () => void;
	} = $props();

	let coverSection: HTMLElement;

	export function focusCover() {
		coverSection.scrollIntoView({ block: 'start' });
		coverSection.focus({ preventScroll: true });
	}

	let metadataHead: HTMLElement;

	/** The request to Claude costs money, so it only brings the button into view. */
	export function focusMetadataSuggestions() {
		metadataHead.scrollIntoView({ block: 'start' });
		metadataHead.querySelector('button')?.focus({ preventScroll: true });
	}

	let coverFileInput: HTMLInputElement | undefined = $state();
	let downloadFileInput: HTMLInputElement | undefined = $state();
	let manualUrlOpen = $state(false);
	let tagDraft = $state('');
	let coverDragOver = $state(false);
	let copiedUrl = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	const MAX_SOURCE_HINTS = 5;
	const numberFmt = new Intl.NumberFormat('de-DE');

	const showStatsSection = $derived(
		post.status === 'published' || (articleStats !== null && articleStats.totalViews > 0)
	);

	const statsTrend = $derived.by(() => {
		if (!articleStats) return null;
		const { last7dViews, prev7dViews, weekTrendPct } = articleStats;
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

	const statsDashboardHref = $derived(
		`/cms/analytics?q=${encodeURIComponent(post.slug)}`
	);

	const overdue = $derived(isReviewOverdue(reviewedAt, reviewInterval));
	const postHasUpdateDraft = $derived(hasUpdateDraft(post));
	const sectionPrefix = $derived(`${SECTION_CONFIGS[contentType].path}/`);
	const previewHref = $derived(contentUrlForItem({ type: contentType, slug: post.slug }));
	const updateDraftPreviewHref = $derived(`${contentUrlForItem(post)}?preview=draft`);
	const topicOptions = $derived.by(() => {
		const names = configuredTopics.map((t) => t.name);
		if (topic && !names.some((n) => n.toLowerCase() === topic.toLowerCase())) {
			return [topic, ...names];
		}
		return names;
	});

	function updateMetaField<K extends keyof ContentMeta>(key: K, value: ContentMeta[K]) {
		onMetaChange({ ...meta, [key]: value });
	}

	const slugHint = $derived(
		slugValid && !post.published_at && slug ? (slugHints(slug, contentType)[0] ?? '') : ''
	);
	const openTagSuggestions = $derived(
		metadataSuggestions?.tags.filter((t) => !findSameTag(t.value, tags)) ?? []
	);

	const openRelatedSuggestions = $derived(
		related.length < MAX_RELATED
			? (metadataSuggestions?.related.filter((r) => !related.includes(r.value)) ?? [])
			: []
	);
	const urlKeys = (entry: string) => sourceUrls(entry).map(sourceUrlKey);
	const listedUrls = $derived(new Set(sources.flatMap(urlKeys)));
	// A suggestion is stale once its line was edited or the link was added by hand.
	const openSourceSuggestions = $derived(
		metadataSuggestions?.sources.filter((s) =>
			s.replaces === null
				? sources.length < MAX_SOURCES && !urlKeys(s.value).some((key) => listedUrls.has(key))
				: sources.includes(s.replaces)
		) ?? []
	);
	const excerptHint = $derived(excerptHints(excerpt)[0] ?? '');
	const relatedHints = $derived(
		related.map((r) => relatedProblem(r, post.slug, knownSlugs)).filter((hint) => hint !== null)
	);
	const openSourceHints = $derived(
		sourceHints(sources).flatMap((hints, i) =>
			hints.length > 0 ? [`Quelle ${i + 1}: ${hints.join(' ')}`] : []
		)
	);

	function dismissSuggestion(field: 'excerpt' | 'slug' | 'topic') {
		if (metadataSuggestions) onMetadataSuggestionsChange?.({ ...metadataSuggestions, [field]: null });
	}

	function dismissListSuggestion(field: 'tags' | 'related' | 'sources', value: string) {
		if (!metadataSuggestions) return;
		const list: FieldSuggestion[] = metadataSuggestions[field];
		const rest = list.filter((s) => s.value !== value);
		onMetadataSuggestionsChange?.({ ...metadataSuggestions, [field]: rest });
	}

	function acceptSource(value: string, replaces: string | null) {
		onSourcesChange(
			replaces === null ? [...sources, value] : sources.map((s) => (s === replaces ? value : s))
		);
	}

	const generatedSlug = $derived(slugify(currentTitle || post.title || ''));
	const canRegenerateSlug = $derived(
		Boolean(generatedSlug) && generatedSlug !== slug.trim()
	);

	async function copyPublicUrl() {
		const targetSlug = (slug || post.slug || '').trim();
		if (!targetSlug || typeof navigator === 'undefined' || !navigator.clipboard) return;
		const path = contentUrlForItem({ type: contentType, slug: targetSlug });
		const fullUrl = typeof window !== 'undefined' ? `${window.location.origin}${path}` : path;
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

{#snippet suggestion(
	label: string,
	suggested: FieldSuggestion,
	onAccept: () => void,
	onDismiss: () => void,
	notes: string[] = []
)}
	<div class="ins-suggestion">
		<p class="ins-suggestion-text">
			<span class="ins-suggestion-label">{label}:</span>
			<strong>{suggested.value}</strong>
			{#if suggested.reason}<span class="ins-suggestion-reason">{suggested.reason}</span>{/if}
			{#each notes as note (note)}<span class="ins-suggestion-reason">{note}</span>{/each}
		</p>
		<div class="ins-field-actions">
			<button
				type="button"
				class="ins-text-btn ins-text-btn--accept"
				aria-label="{label} „{suggested.value}“ übernehmen"
				onclick={onAccept}
			>
				Übernehmen
			</button>
			<button
				type="button"
				class="ins-text-btn"
				aria-label="{label} „{suggested.value}“ ablehnen"
				onclick={onDismiss}
			>
				Ablehnen
			</button>
		</div>
	</div>
{/snippet}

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
							? `${postHasUpdateDraft ? 'Live · Entwurf' : 'Live'}${post.issue_number ? ` · ${formatIssueNumber(post.issue_number)}` : ''}`
							: statusLabel(post.status)}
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
					<dt>{postHasUpdateDraft ? 'Entwurf bearbeitet' : 'Aktualisiert'}</dt>
					<dd class="tabular">
						{formatGermanDate(
							postHasUpdateDraft && post.draft_revision
								? post.draft_revision.updated_at
								: post.updated_at
						)}
					</dd>
				</div>
			</dl>
		</section>

		{#if showStatsSection}
			<section class="ins-section ins-section--stats" aria-label="Artikelstatistik">
				<div class="ins-section-head">
					<h3 class="ins-section-title">Aufrufe</h3>
					<div class="ins-stats-actions">
						{#if onRefreshArticleStats && (articleStatsStatus === 'ready' || articleStatsStatus === 'error')}
							<button
								type="button"
								class="ins-stats-refresh"
								title="Aufrufzahlen aktualisieren"
								aria-label="Aufrufzahlen aktualisieren"
								onclick={onRefreshArticleStats}
							>
								<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
									<path
										d="M13 8a5 5 0 1 1-1.4-3.5M13 2.5v2.75h-2.75"
										stroke="currentColor"
										stroke-width="1.5"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								</svg>
							</button>
						{/if}
						<a href={statsDashboardHref} class="ins-stats-link">Statistik öffnen</a>
					</div>
				</div>

				{#if articleStatsStatus === 'loading'}
					<p class="ins-stats-note">Aufrufzahlen werden geladen …</p>
				{:else if articleStatsStatus === 'ready' && articleStats}
					<div class="ins-stats-grid tabular">
						<div class="ins-stat-box">
							<span class="ins-stat-label">Gesamt</span>
							<strong class="ins-stat-val">{numberFmt.format(articleStats.totalViews)}</strong>
						</div>
						<div class="ins-stat-box">
							<span class="ins-stat-label">Letzte 7 Tage</span>
							<div class="ins-stat-val-row">
								<strong class="ins-stat-val ins-stat-val--accent">
									{numberFmt.format(articleStats.last7dViews)}
								</strong>
								{#if statsTrend}
									<span
										class="ins-stat-trend ins-stat-trend--{statsTrend.tone}"
										title="Vorwoche: {numberFmt.format(articleStats.prev7dViews)} Aufrufe"
									>
										{statsTrend.text}
									</span>
								{/if}
							</div>
						</div>
					</div>
					<p class="ins-stats-foot tabular">
						Vorwoche: {numberFmt.format(articleStats.prev7dViews)} {articleStats.prev7dViews === 1 ? 'Aufruf' : 'Aufrufe'}
					</p>
				{:else if articleStatsStatus === 'not_configured' || articleStatsStatus === 'missing_credentials'}
					<p class="ins-stats-note">
						Umami-API ist noch nicht eingerichtet. <a href="/cms/analytics" class="ins-stats-link">Einrichten</a>
					</p>
				{:else}
					<p class="ins-stats-note">
						Aufrufzahlen derzeit nicht erreichbar.
						{#if onRefreshArticleStats}
							<button type="button" class="ins-stats-retry" onclick={onRefreshArticleStats}>
								Erneut laden
							</button>
						{/if}
					</p>
				{/if}
			</section>
		{/if}

		<section class="ins-section">
			<div class="ins-section-head" bind:this={metadataHead}>
				<h3 class="ins-section-title">Einordnung &amp; Adresse</h3>
				{#if onSuggestMetadata}
					<button
						type="button"
						class="ins-text-btn"
						disabled={suggestingMetadata}
						title="Claude liest den Beitrag und schlägt Kurzbeschreibung, Thema, Tags, Slug, verwandte Inhalte und Quellen vor"
						onclick={onSuggestMetadata}
					>
						{suggestingMetadata ? 'Claude liest …' : 'Vorschläge holen'}
					</button>
				{/if}
			</div>
			<p class="ins-hint ins-hint--note" role="status">{metadataNotice}</p>

			<div class="ins-field">
				<label for="ins-excerpt">Kurzbeschreibung</label>
				<textarea
					id="ins-excerpt"
					class="ins-textarea"
					rows="4"
					value={excerpt}
					oninput={(e) => onExcerptChange(e.currentTarget.value)}
					placeholder="Worum es geht, in 1 bis 2 Sätzen"
				></textarea>
				{#if excerptHint}
					<p class="ins-hint ins-hint--warn">{excerptHint}</p>
				{/if}
				{#if metadataSuggestions?.excerpt && metadataSuggestions.excerpt.value !== excerpt}
					{@const suggested = metadataSuggestions.excerpt}
					{@render suggestion(
						'Kurzbeschreibung',
						suggested,
						() => onExcerptChange(suggested.value),
						() => dismissSuggestion('excerpt')
					)}
				{/if}
			</div>

			<div class="ins-field">
				<label for="ins-type">Inhaltstyp</label>
				<select
					id="ins-type"
					class="ins-control"
					value={contentType}
					onchange={(e) => onTypeChange(e.currentTarget.value as ContentType)}
				>
					{#each CONTENT_TYPES as t (t)}
						<option value={t}>{SECTION_CONFIGS[t].singular} ({t})</option>
					{/each}
				</select>
			</div>

			<div class="ins-field">
				<label for="ins-status">Redaktionsstatus</label>
				<select
					id="ins-status"
					class="ins-control"
					value={contentStatus}
					onchange={(e) => onStatusChange(e.currentTarget.value as ContentStatus)}
				>
					{#each CONTENT_STATUSES as st (st)}
						<option value={st}>{statusLabel(st)} ({st})</option>
					{/each}
				</select>
			</div>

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
				<div class="ins-section-head">
					<label for="ins-topic">Thema</label>
					<button type="button" class="ins-text-btn" onclick={onOpenTopicsManager}>
						Verwalten
					</button>
				</div>
				{#if topicOptions.length > 0}
					<select
						id="ins-topic"
						class="ins-control"
						value={topic}
						onchange={(e) => onTopicChange(e.currentTarget.value)}
					>
						{#each topicOptions as opt (opt)}
							<option value={opt}>{opt}</option>
						{/each}
					</select>
				{:else}
					<input
						id="ins-topic"
						type="text"
						class="ins-control"
						value={topic}
						oninput={(e) => onTopicChange(e.currentTarget.value)}
						list="nyxta-topics"
						placeholder="z. B. SOC"
					/>
				{/if}
				{#if metadataSuggestions?.topic && metadataSuggestions.topic.value !== topic}
					{@const suggested = metadataSuggestions.topic}
					{@render suggestion('Thema', suggested, () => onTopicChange(suggested.value), () =>
						dismissSuggestion('topic')
					)}
				{/if}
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
				{#if tags.length < MAX_TAGS_PER_POST}
					{#each openTagSuggestions as suggested (suggested.value)}
						{@render suggestion(
							suggested.isNew ? 'Neuer Tag' : 'Tag',
							suggested,
							() => addTagValue(suggested.value),
							() => dismissListSuggestion('tags', suggested.value)
						)}
					{/each}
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
					<span class="slug-prefix">{sectionPrefix}</span>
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
						Nach dem Veröffentlichen leitet die alte Adresse hierher weiter.
					</p>
				{:else if slugHint}
					<p class="ins-hint ins-hint--warn">{slugHint}</p>
				{/if}
				{#if metadataSuggestions?.slug && !post.published_at && metadataSuggestions.slug.value !== slug}
					{@const suggested = metadataSuggestions.slug}
					{@render suggestion('Slug', suggested, () => onSlugChange(suggested.value), () =>
						dismissSuggestion('slug')
					)}
				{/if}
				{#if post.old_slugs?.length}
					<p class="ins-hint" id="ins-old-slugs-label">Alte Adressen, die hierher weiterleiten:</p>
					<ul class="old-slugs" aria-labelledby="ins-old-slugs-label">
						{#each post.old_slugs as old (old)}
							<li>
								<span class="old-slug">{old}</span>
								<button
									type="button"
									class="ins-text-btn"
									aria-label="Weiterleitung von {old} entfernen"
									disabled={saving}
									onclick={() => onRemoveOldSlug(old)}
								>
									Entfernen
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</section>

		<section class="ins-section">
			<h3 class="ins-section-title">Prüfung, Lizenz &amp; Verknüpfungen</h3>

			<div class="ins-field">
				<label for="ins-reviewed-at">Zuletzt geprüft am (JJJJ-MM-TT)</label>
				<input
					id="ins-reviewed-at"
					type="date"
					class="ins-control ins-control--mono"
					value={reviewedAt}
					oninput={(e) => onReviewedAtChange(e.currentTarget.value)}
				/>
			</div>

			<div class="ins-field">
				<label for="ins-review-interval">Prüfintervall</label>
				<input
					id="ins-review-interval"
					type="text"
					class="ins-control ins-control--mono"
					value={reviewInterval}
					oninput={(e) => onReviewIntervalChange(e.currentTarget.value)}
					placeholder="6m, 12m, 24m"
				/>
				{#if overdue}
					<p class="ins-hint ins-hint--warn" role="status">
						Prüfung überfällig — bitte Inhalt fachlich prüfen und Datum aktualisieren.
					</p>
				{/if}
			</div>

			<div class="ins-field">
				<label for="ins-license">Lizenz (SPDX)</label>
				<input
					id="ins-license"
					type="text"
					class="ins-control ins-control--mono"
					value={license}
					oninput={(e) => onLicenseChange(e.currentTarget.value)}
					list="nyxta-licenses"
					placeholder="CC-BY-SA-4.0 oder Apache-2.0"
				/>
				<datalist id="nyxta-licenses">
					{#each Object.keys(KNOWN_LICENSES) as lic (lic)}
						<option value={lic}></option>
					{/each}
				</datalist>
			</div>

			<div class="ins-field">
				<label for="ins-ai-assist">KI-Unterstützung (optional)</label>
				<select
					id="ins-ai-assist"
					class="ins-control"
					value={aiAssist}
					onchange={(e) => onAiAssistChange(e.currentTarget.value as AiAssistLevel | '')}
				>
					<option value="">Nicht angegeben</option>
					{#each AI_ASSIST_LEVELS as lvl (lvl)}
						<option value={lvl}>{lvl}</option>
					{/each}
				</select>
			</div>

			<div class="ins-field">
				<label for="ins-related">Verwandte Slugs (kommagetrennt)</label>
				<input
					id="ins-related"
					type="text"
					class="ins-control ins-control--mono"
					value={related.join(', ')}
					onchange={(e) => onRelatedChange(normalizeSlugList(e.currentTarget.value))}
					placeholder="slug-a, slug-b"
				/>
				{#each relatedHints as hint (hint)}
					<p class="ins-hint ins-hint--warn">{hint}</p>
				{/each}
				{#each openRelatedSuggestions as suggested (suggested.value)}
					{@render suggestion(
						'Verwandt',
						{ value: suggested.title, reason: suggested.reason },
						() => onRelatedChange([...related, suggested.value]),
						() => dismissListSuggestion('related', suggested.value),
						[`Slug: ${suggested.value}`]
					)}
				{/each}
			</div>

			<div class="ins-field">
				<label for="ins-sources">Quellen (eine pro Zeile)</label>
				<textarea
					id="ins-sources"
					class="ins-textarea ins-control--mono"
					rows="3"
					value={sources.join('\n')}
					onchange={(e) =>
						onSourcesChange(
							e.currentTarget.value
								.split('\n')
								.map((s) => s.trim())
								.filter(Boolean)
						)}
					placeholder={SOURCE_FORMAT}
				></textarea>
				{#each openSourceHints.slice(0, MAX_SOURCE_HINTS) as hint (hint)}
					<p class="ins-hint ins-hint--warn">{hint}</p>
				{/each}
				{#if openSourceHints.length > MAX_SOURCE_HINTS}
					<p class="ins-hint ins-hint--note">
						Hinweise zu {openSourceHints.length - MAX_SOURCE_HINTS} weiteren Quellen
					</p>
				{/if}
				{#each openSourceSuggestions as suggested (suggested.value)}
					{@render suggestion(
						suggested.replaces === null ? 'Neue Quelle' : 'Quelle',
						suggested,
						() => acceptSource(suggested.value, suggested.replaces),
						() => dismissListSuggestion('sources', suggested.value),
						[
							suggested.replaces === null ? 'Link aus dem Text' : `Bisher: ${suggested.replaces}`,
							suggested.incomplete
						].filter(Boolean)
					)}
				{/each}
			</div>
		</section>

		{#if contentType !== 'beitrag'}
			<section class="ins-section">
				<h3 class="ins-section-title">Felder für {SECTION_CONFIGS[contentType].singular}</h3>

				{#if contentType === 'glossar'}
					<div class="ins-field">
						<label for="meta-short">Kurzdefinition (Pflicht)</label>
						<textarea
							id="meta-short"
							class="ins-textarea"
							rows="2"
							value={meta.short ?? ''}
							oninput={(e) => updateMetaField('short', e.currentTarget.value || undefined)}
						></textarea>
					</div>
					<div class="ins-field">
						<label for="meta-en-term">Englischer Begriff</label>
						<input
							id="meta-en-term"
							type="text"
							class="ins-control"
							value={meta.en_term ?? ''}
							oninput={(e) => updateMetaField('en_term', e.currentTarget.value || undefined)}
						/>
					</div>
					<div class="ins-field">
						<label for="meta-aliases">Synonyme / Kürzel (kommagetrennt)</label>
						<input
							id="meta-aliases"
							type="text"
							class="ins-control"
							value={(meta.aliases ?? []).join(', ')}
							onchange={(e) => updateMetaField('aliases', normalizeStringList(e.currentTarget.value))}
						/>
					</div>
				{:else if contentType === 'use-case'}
					<div class="ins-field">
						<label for="meta-data-sources">Datenquellen (kommagetrennt, Pflicht)</label>
						<input
							id="meta-data-sources"
							type="text"
							class="ins-control"
							value={(meta.data_sources ?? []).join(', ')}
							onchange={(e) =>
								updateMetaField('data_sources', normalizeStringList(e.currentTarget.value))}
							placeholder="Sysmon, Windows Event Log"
						/>
					</div>
					<div class="ins-field">
						<label for="meta-mitre">MITRE ATT&amp;CK (kommagetrennt, Pflicht)</label>
						<input
							id="meta-mitre"
							type="text"
							class="ins-control ins-control--mono"
							value={(meta.mitre_attack ?? []).join(', ')}
							onchange={(e) => updateMetaField('mitre_attack', normalizeMitreIds(e.currentTarget.value))}
							placeholder="T1059.001, T1003"
						/>
					</div>
					<div class="ins-field">
						<label for="meta-severity">Schweregrad (Pflicht)</label>
						<select
							id="meta-severity"
							class="ins-control"
							value={meta.severity ?? ''}
							onchange={(e) => updateMetaField('severity', e.currentTarget.value || undefined)}
						>
							<option value="">Wählen …</option>
							<option value="low">low</option>
							<option value="medium">medium</option>
							<option value="high">high</option>
							<option value="critical">critical</option>
						</select>
					</div>
					<div class="ins-field">
						<label for="meta-maturity">Reifegrad (Pflicht)</label>
						<input
							id="meta-maturity"
							type="text"
							class="ins-control"
							value={meta.maturity ?? ''}
							oninput={(e) => updateMetaField('maturity', e.currentTarget.value || undefined)}
							placeholder="z. B. produktiv, beta, experimentell"
						/>
					</div>
					<div class="ins-field">
						<label for="meta-fp">Fehlalarme (kommagetrennt)</label>
						<input
							id="meta-fp"
							type="text"
							class="ins-control"
							value={(meta.false_positives ?? []).join(', ')}
							onchange={(e) =>
								updateMetaField('false_positives', normalizeStringList(e.currentTarget.value))}
						/>
					</div>
				{:else if contentType === 'regel'}
					<div class="ins-field">
						<label for="meta-format">Format (Pflicht)</label>
						<input
							id="meta-format"
							type="text"
							class="ins-control ins-control--mono"
							value={meta.format ?? ''}
							oninput={(e) => updateMetaField('format', e.currentTarget.value || undefined)}
							placeholder="Sigma, EQL, KQL, YARA"
						/>
					</div>
					<div class="ins-field">
						<label for="meta-rule-file">Regeldatei (Pflicht)</label>
						<input
							id="meta-rule-file"
							type="text"
							class="ins-control ins-control--mono"
							value={meta.rule_file ?? ''}
							oninput={(e) => updateMetaField('rule_file', e.currentTarget.value || undefined)}
							placeholder="/rules/sigma/beispiel.yml"
						/>
					</div>
					<div class="ins-field">
						<label for="meta-tested">Getestet mit (kommagetrennt, Pflicht)</label>
						<input
							id="meta-tested"
							type="text"
							class="ins-control"
							value={(meta.tested_with ?? []).join(', ')}
							onchange={(e) =>
								updateMetaField('tested_with', normalizeStringList(e.currentTarget.value))}
							placeholder="Elastic 8.15, Sysmon 15"
						/>
					</div>
					<div class="ins-field">
						<label for="meta-regel-mitre">MITRE ATT&amp;CK (optional)</label>
						<input
							id="meta-regel-mitre"
							type="text"
							class="ins-control ins-control--mono"
							value={(meta.mitre_attack ?? []).join(', ')}
							onchange={(e) => updateMetaField('mitre_attack', normalizeMitreIds(e.currentTarget.value))}
							placeholder="T1059"
						/>
					</div>
				{:else if contentType === 'vorlage'}
					<div class="ins-field">
						<label for="meta-download">Download-Pfad / URL (Pflicht)</label>
						<input
							id="meta-download"
							type="text"
							class="ins-control ins-control--mono"
							value={meta.download ?? ''}
							oninput={(e) => updateMetaField('download', e.currentTarget.value || undefined)}
							placeholder="/downloads/checkliste.pdf oder /uploads/…"
						/>
						<input
							bind:this={downloadFileInput}
							type="file"
							hidden
							onchange={(e) => {
								const f = e.currentTarget.files?.[0];
								if (f) onUploadDownloadFile(f);
								e.currentTarget.value = '';
							}}
						/>
						<button
							type="button"
							class="ins-btn"
							disabled={uploading}
							onclick={() => downloadFileInput?.click()}
						>
							{uploading ? 'Lädt …' : 'Vorlagendatei hochladen'}
						</button>
					</div>
					<div class="ins-field">
						<label for="meta-audience">Zielgruppe (Pflicht)</label>
						<input
							id="meta-audience"
							type="text"
							class="ins-control"
							value={meta.audience ?? ''}
							oninput={(e) => updateMetaField('audience', e.currentTarget.value || undefined)}
							placeholder="z. B. SOC-Analysten, ISB"
						/>
					</div>
				{:else if contentType === 'leitfaden'}
					<div class="ins-field">
						<label for="meta-steps">Schritte (Slugs in Reihenfolge, kommagetrennt, Pflicht)</label>
						<textarea
							id="meta-steps"
							class="ins-textarea ins-control--mono"
							rows="3"
							value={(meta.steps ?? []).join(', ')}
							onchange={(e) => updateMetaField('steps', normalizeSlugList(e.currentTarget.value))}
							placeholder="schritt-1-slug, schritt-2-slug"
						></textarea>
					</div>
					<div class="ins-field">
						<label for="meta-est-time">Geschätzte Dauer (optional)</label>
						<input
							id="meta-est-time"
							type="text"
							class="ins-control"
							value={meta.estimated_time ?? ''}
							oninput={(e) => updateMetaField('estimated_time', e.currentTarget.value || undefined)}
							placeholder="z. B. 45 Min."
						/>
					</div>
				{/if}
			</section>
		{/if}

		<section class="ins-section" bind:this={coverSection} tabindex="-1" aria-labelledby="ins-cover-title">
			<div class="ins-section-head">
				<h3 class="ins-section-title" id="ins-cover-title">Titelbild</h3>
				{#if coverImage}
					<button type="button" class="ins-text-btn ins-text-btn--danger" onclick={onClearCover}>
						Entfernen
					</button>
				{/if}
			</div>

			{#if coverImage}
				<CoverImage
					src={coverImage}
					alt={coverCaption || 'Titelbild-Vorschau'}
					drawing={Boolean(coverDrawingMeta)}
					compact
				/>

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

			{#if post.status !== 'published'}
				<a
					href={previewHref}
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
					Vorschau im Browser ansehen
				</a>
			{:else}
				{#if postHasUpdateDraft}
					<a
						href={updateDraftPreviewHref}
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
						Änderungsentwurf im Browser ansehen
					</a>

					{#if confirmDiscardDraft && onConfirmDiscardDraft && onCancelDiscardDraft}
						<div class="ins-confirm-box" role="alert">
							<p>Alle unveröffentlichten Änderungen verwerfen und zur Live-Version zurückkehren?</p>
							<div class="ins-confirm-btns">
								<button
									type="button"
									class="ins-btn ins-btn--danger-solid"
									onclick={onConfirmDiscardDraft}
									disabled={saving}
								>
									Entwurf verwerfen
								</button>
								<button type="button" class="ins-btn" onclick={onCancelDiscardDraft}>Abbrechen</button>
							</div>
						</div>
					{:else if onRequestDiscardDraft}
						<button
							type="button"
							class="ins-btn ins-btn--full"
							onclick={onRequestDiscardDraft}
							disabled={saving}
						>
							Änderungsentwurf verwerfen
						</button>
					{/if}
				{/if}

				{#if confirmUnpublish}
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

	.ins-section--stats {
		padding: 12px 16px;
		gap: 8px;
		background-color: var(--bg-page);
	}

	.ins-stats-actions {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	.ins-stats-refresh {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		padding: 0;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.ins-stats-refresh:hover {
		background-color: var(--bg-subtle);
		color: var(--ink-primary);
	}

	.ins-stats-link,
	.ins-stats-retry {
		font-size: 11.5px;
		font-weight: 500;
		color: var(--accent);
		background: transparent;
		border: 0;
		padding: 0;
		cursor: pointer;
	}

	.ins-stats-link:hover,
	.ins-stats-retry:hover {
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.ins-stats-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		overflow: hidden;
	}

	.ins-stat-box {
		padding: 8px 10px;
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.ins-stat-box + .ins-stat-box {
		border-left: 1px solid var(--line-hairline);
	}

	.ins-stat-label {
		font-size: 11px;
		font-weight: 500;
		color: var(--ink-muted);
	}

	.ins-stat-val-row {
		display: flex;
		align-items: baseline;
		gap: 6px;
		flex-wrap: wrap;
	}

	.ins-stat-val {
		font-size: 17px;
		font-weight: 600;
		line-height: 1.2;
		color: var(--ink-primary);
	}

	.ins-stat-val--accent {
		color: var(--accent);
	}

	.ins-stat-trend {
		font-size: 11px;
		font-weight: 600;
	}

	.ins-stat-trend--up {
		color: var(--status-live);
	}

	.ins-stat-trend--down {
		color: var(--status-danger);
	}

	.ins-stat-trend--flat {
		color: var(--ink-muted);
	}

	.ins-stat-trend--new {
		color: var(--accent);
	}

	.ins-stats-foot,
	.ins-stats-note {
		margin: 0;
		font-size: 11.5px;
		color: var(--ink-muted);
		line-height: 1.4;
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

	.ins-textarea {
		width: 100%;
		padding: 6px 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--ink-primary);
		resize: vertical;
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

	.ins-hint--note {
		color: var(--ink-muted);
	}

	.ins-hint--note:empty {
		display: none;
	}

	.old-slugs {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.old-slugs li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.old-slug {
		min-width: 0;
		overflow-wrap: anywhere;
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.ins-suggestion {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		margin-top: 2px;
		padding: 6px 8px;
		border-left: 2px solid var(--accent);
		background-color: var(--accent-soft);
	}

	.ins-suggestion-text {
		margin: 0;
		font-size: 12px;
		line-height: 1.4;
		color: var(--ink-primary);
		overflow-wrap: anywhere;
	}

	.ins-suggestion-label {
		color: var(--ink-secondary);
	}

	.ins-suggestion-reason {
		display: block;
		color: var(--ink-secondary);
	}

	.ins-suggestion .ins-text-btn {
		padding-left: 0;
		color: var(--ink-secondary);
	}

	.ins-suggestion .ins-text-btn--accept {
		color: var(--accent);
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
