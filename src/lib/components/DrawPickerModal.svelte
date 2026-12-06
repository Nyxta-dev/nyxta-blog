<script lang="ts">
	import { onMount } from 'svelte';
	import type {
		DrawDrawingItem,
		DrawFolderItem,
		DrawSnapshotResponse,
		DrawSpace
	} from '#lib/drawTypes';
	import { formatGermanDate } from '#lib/slug';

	let {
		drawPublicUrl,
		targetLabel = 'In Beitrag einfügen',
		onClose,
		onImportSnapshot,
		onOpenCrop,
		onOpenEmbed
	}: {
		drawPublicUrl: string;
		targetLabel?: string;
		onClose: () => void;
		onImportSnapshot: (snapshot: DrawSnapshotResponse) => void;
		onOpenCrop: (drawing: DrawDrawingItem) => void;
		onOpenEmbed: (drawing: DrawDrawingItem) => void;
	} = $props();

	let tab = $state<'import' | 'create'>('import');
	let loading = $state(true);
	let errorCode = $state<string | null>(null);
	let errorMessage = $state('');
	let canAccessTeam = $state(false);
	let drawings = $state<DrawDrawingItem[]>([]);
	let folders = $state<DrawFolderItem[]>([]);

	// Filter state
	let query = $state('');
	let spaceFilter = $state<'all' | DrawSpace>('all');
	let importingId = $state<string | null>(null);
	let actionNotice = $state('');
	let emptyPreviewIds = $state<Set<string>>(new Set());

	// Create form state (default Space: Private per domain decision)
	let createName = $state('');
	let createSpace = $state<DrawSpace>('private');
	let createFolderId = $state<string>('');
	let creating = $state(false);
	let createError = $state('');

	let searchInputEl: HTMLInputElement | undefined = $state();
	let nameInputEl: HTMLInputElement | undefined = $state();

	const filteredDrawings = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return drawings.filter((d) => {
			if (spaceFilter !== 'all' && d.space !== spaceFilter) return false;
			if (!q) return true;
			return (
				d.name.toLowerCase().includes(q) ||
				(d.folderPath || '').toLowerCase().includes(q)
			);
		});
	});

	const foldersForCreateSpace = $derived(
		folders
			.filter((f) => f.space === createSpace)
			.sort((a, b) => a.path.localeCompare(b.path, 'de', { sensitivity: 'base' }))
	);

	async function loadDrawings() {
		loading = true;
		errorCode = null;
		errorMessage = '';
		try {
			const res = await fetch('/api/draw/drawings');
			const body = (await res.json().catch(() => ({}))) as {
				configured?: boolean;
				canAccessTeam?: boolean;
				drawings?: DrawDrawingItem[];
				folders?: DrawFolderItem[];
				error?: string;
				message?: string;
			};
			if (!res.ok) {
				errorCode = body.error || 'upstream_error';
				errorMessage = body.message || 'Draw konnte nicht geladen werden.';
				return;
			}
			canAccessTeam = Boolean(body.canAccessTeam);
			drawings = Array.isArray(body.drawings) ? body.drawings : [];
			folders = Array.isArray(body.folders) ? body.folders : [];
			if (!canAccessTeam) {
				if (spaceFilter === 'team') spaceFilter = 'all';
				if (createSpace === 'team') createSpace = 'private';
			}
		} catch {
			errorCode = 'upstream_error';
			errorMessage = 'Verbindung zu Draw fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	async function importDrawingDirectly(drawing: DrawDrawingItem) {
		importingId = drawing.id;
		actionNotice = '';
		try {
			const res = await fetch(`/api/draw/drawings/${encodeURIComponent(drawing.id)}/snapshot`, {
				method: 'POST'
			});
			const body = (await res.json().catch(() => ({}))) as DrawSnapshotResponse & {
				error?: string;
				message?: string;
			};
			if (!res.ok) {
				actionNotice =
					body.message ||
					(res.status === 422
						? 'Dieses Drawing ist noch leer. Öffne es zum Bearbeiten, um Elemente zu zeichnen.'
						: 'Snapshot konnte nicht erstellt werden.');
				return;
			}
			onImportSnapshot(body);
		} catch {
			actionNotice = 'Snapshot konnte nicht erstellt werden.';
		} finally {
			importingId = null;
		}
	}

	async function submitCreate(event: SubmitEvent) {
		event.preventDefault();
		const trimmed = createName.trim();
		if (!trimmed) {
			createError = 'Bitte gib einen Namen für das neue Drawing ein.';
			return;
		}
		creating = true;
		createError = '';
		try {
			const res = await fetch('/api/draw/drawings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: trimmed,
					space: createSpace,
					folderId: createFolderId || null
				})
			});
			const body = (await res.json().catch(() => ({}))) as {
				drawing?: DrawDrawingItem;
				message?: string;
			};
			if (!res.ok || !body.drawing) {
				createError = body.message || 'Drawing konnte nicht erstellt werden.';
				return;
			}
			onOpenEmbed(body.drawing);
		} catch {
			createError = 'Verbindung zu Draw fehlgeschlagen.';
		} finally {
			creating = false;
		}
	}

	function markPreviewEmpty(id: string) {
		if (emptyPreviewIds.has(id)) return;
		const next = new Set(emptyPreviewIds);
		next.add(id);
		emptyPreviewIds = next;
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
		}
	}

	onMount(() => {
		void loadDrawings();
		searchInputEl?.focus();
	});

	$effect(() => {
		if (tab === 'create') {
			queueMicrotask(() => nameInputEl?.focus());
		}
	});
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="draw-backdrop" role="presentation" onclick={onClose}>
	<div
		class="draw-dialog"
		role="dialog"
		aria-modal="true"
		aria-labelledby="draw-picker-title"
		tabindex="-1"
		onclick={(e) => e.stopPropagation()}
		onkeydown={(e) => e.stopPropagation()}
	>
		<header class="dp-head">
			<div class="dp-head-left">
				<span class="dp-head-icon" aria-hidden="true">
					<svg width="15" height="15" viewBox="0 0 16 16" fill="none">
						<path d="M11.5 2.5l2 2-7.5 7.5-3 .75.75-3L11.5 2.5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
					</svg>
				</span>
				<h2 id="draw-picker-title" class="dp-title">Draw · {targetLabel}</h2>
				<span class="dp-host">{drawPublicUrl.replace(/^https?:\/\//, '')}</span>
			</div>
			<div class="dp-head-right">
				<div class="dp-tabs" role="tablist" aria-label="Draw-Aktion">
					<button
						type="button"
						role="tab"
						aria-selected={tab === 'import'}
						class="dp-tab"
						class:dp-tab--active={tab === 'import'}
						onclick={() => (tab = 'import')}
					>
						Importieren
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={tab === 'create'}
						class="dp-tab"
						class:dp-tab--active={tab === 'create'}
						disabled={errorCode === 'no_draw_account'}
						onclick={() => (tab = 'create')}
					>
						Neu erstellen
					</button>
				</div>
				<button type="button" class="dp-close" aria-label="Schließen" onclick={onClose}>
					<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
					</svg>
				</button>
			</div>
		</header>

		{#if loading}
			<div class="dp-body" aria-label="Drawings werden geladen">
				<div class="dp-grid">
					{#each [1, 2, 3, 4, 5, 6] as n (n)}
						<div class="dp-skel-card" aria-hidden="true">
							<div class="dp-skel-thumb"></div>
							<div class="dp-skel-meta">
								<span class="dp-skel-line dp-skel-line--title"></span>
								<span class="dp-skel-line dp-skel-line--sub"></span>
							</div>
						</div>
					{/each}
				</div>
			</div>
		{:else if errorCode}
			<div class="dp-state" role="alert">
				<p class="dp-err">{errorMessage}</p>
				<div class="dp-state-actions">
					{#if errorCode === 'no_draw_account'}
						<a
							href={drawPublicUrl}
							target="_blank"
							rel="noopener noreferrer"
							class="btn btn--secondary"
						>
							Draw öffnen
						</a>
					{:else}
						<button type="button" class="btn btn--secondary" onclick={() => void loadDrawings()}>
							Erneut versuchen
						</button>
					{/if}
					<button type="button" class="btn btn--ghost" onclick={onClose}>Schließen</button>
				</div>
			</div>
		{:else if tab === 'import'}
			<div class="dp-toolbar">
				<div class="dp-search-box">
					<svg class="dp-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<circle cx="7.2" cy="7.2" r="4.7" stroke="currentColor" stroke-width="1.5" />
						<path d="M10.8 10.8L13.8 13.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
					</svg>
					<input
						bind:this={searchInputEl}
						type="search"
						class="dp-search"
						bind:value={query}
						placeholder="Drawings nach Name oder Ordner filtern …"
						aria-label="Drawings filtern"
					/>
				</div>
				<div class="dp-space-filter" role="group" aria-label="Space filtern">
					<button
						type="button"
						class="dp-chip"
						class:dp-chip--active={spaceFilter === 'all'}
						aria-pressed={spaceFilter === 'all'}
						onclick={() => (spaceFilter = 'all')}
					>
						Alle <span class="tabular">{drawings.length}</span>
					</button>
					<button
						type="button"
						class="dp-chip"
						class:dp-chip--active={spaceFilter === 'private'}
						aria-pressed={spaceFilter === 'private'}
						onclick={() => (spaceFilter = 'private')}
					>
						Private <span class="tabular">{drawings.filter((d) => d.space === 'private').length}</span>
					</button>
					{#if canAccessTeam}
						<button
							type="button"
							class="dp-chip"
							class:dp-chip--active={spaceFilter === 'team'}
							aria-pressed={spaceFilter === 'team'}
							onclick={() => (spaceFilter = 'team')}
						>
							Team <span class="tabular">{drawings.filter((d) => d.space === 'team').length}</span>
						</button>
					{/if}
				</div>
			</div>

			{#if actionNotice}
				<div class="dp-banner" role="alert">
					<span>{actionNotice}</span>
					<button
						type="button"
						class="dp-banner-close"
						aria-label="Hinweis schließen"
						onclick={() => (actionNotice = '')}
					>
						<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
						</svg>
					</button>
				</div>
			{/if}

			<div class="dp-body">
				{#if filteredDrawings.length === 0}
					<div class="dp-empty">
						<p>
							{drawings.length === 0
								? 'Noch keine Drawings in Draw vorhanden.'
								: 'Keine Drawings für diesen Filter gefunden.'}
						</p>
						<button type="button" class="btn btn--primary" onclick={() => (tab = 'create')}>
							Neues Drawing erstellen
						</button>
					</div>
				{:else}
					<div class="dp-grid">
						{#each filteredDrawings as drawing (drawing.id)}
							<article class="dp-card">
								<div class="dp-thumb">
									{#if emptyPreviewIds.has(drawing.id)}
										<span class="dp-thumb-empty">Leeres Drawing</span>
									{:else}
										<img
											src="/api/draw/drawings/{encodeURIComponent(drawing.id)}/preview"
											alt={drawing.name}
											loading="lazy"
											class="dp-thumb-img"
											onerror={() => markPreviewEmpty(drawing.id)}
										/>
									{/if}
								</div>
								<div class="dp-card-meta">
									<div class="dp-card-head">
										<h3 class="dp-card-title" title={drawing.name}>{drawing.name}</h3>
										<span
											class="dp-space-badge"
											class:dp-space-badge--team={drawing.space === 'team'}
										>
											{drawing.space === 'team' ? 'Team' : 'Private'}
										</span>
									</div>
									<div class="dp-card-sub tabular">
										{#if drawing.folderPath}
											<span class="dp-card-folder" title={drawing.folderPath}>
												{drawing.folderPath}
											</span>
											<span aria-hidden="true">·</span>
										{/if}
										<span>{formatGermanDate(drawing.updatedAt)}</span>
									</div>
								</div>
								<div class="dp-card-actions">
									{#if emptyPreviewIds.has(drawing.id)}
										<button
											type="button"
											class="dp-card-btn dp-card-btn--primary dp-card-btn--span"
											disabled={importingId !== null}
											onclick={() => onOpenEmbed(drawing)}
										>
											In Draw zeichnen
										</button>
									{:else}
										<button
											type="button"
											class="dp-card-btn dp-card-btn--primary"
											disabled={importingId !== null}
											onclick={() => void importDrawingDirectly(drawing)}
										>
											{importingId === drawing.id ? 'Exportiert …' : 'Übernehmen'}
										</button>
										<button
											type="button"
											class="dp-card-btn dp-card-btn--crop"
											disabled={importingId !== null}
											onclick={() => onOpenCrop(drawing)}
											title="Bestimmten Ausschnitt aus diesem Drawing zuschneiden"
										>
											<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
												<path
													d="M4.5 1.75v9.75h9.75M1.75 4.5H11.5v9.75"
													stroke="currentColor"
													stroke-width="1.45"
													stroke-linecap="round"
													stroke-linejoin="round"
												/>
											</svg>
											<span>Ausschnitt</span>
										</button>
										<button
											type="button"
											class="dp-card-btn dp-card-btn--icon"
											disabled={importingId !== null}
											onclick={() => onOpenEmbed(drawing)}
											aria-label="In Draw bearbeiten"
											title="In Draw bearbeiten"
										>
											<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
												<path
													d="M11.5 2.5l2 2-7.5 7.5-3 .75.75-3L11.5 2.5Z"
													stroke="currentColor"
													stroke-width="1.45"
													stroke-linejoin="round"
												/>
											</svg>
										</button>
									{/if}
								</div>
							</article>
						{/each}
					</div>
				{/if}
			</div>
		{:else}
			<form class="dp-create-form" onsubmit={submitCreate}>
				<div class="dp-field">
					<label for="dp-new-name">Name des Drawings</label>
					<input
						id="dp-new-name"
						bind:this={nameInputEl}
						type="text"
						class="dp-input"
						bind:value={createName}
						maxlength="200"
						placeholder="z. B. WireGuard-Tunnel & CrowdSec-WAF"
						required
					/>
				</div>

				<div class="dp-field">
					<span class="dp-field-label">Space in Draw</span>
					<div class="dp-space-choices" role="radiogroup" aria-label="Space wählen">
						<button
							type="button"
							role="radio"
							aria-checked={createSpace === 'private'}
							class="dp-space-option"
							class:dp-space-option--active={createSpace === 'private'}
							onclick={() => {
								createSpace = 'private';
								createFolderId = '';
							}}
						>
							<span class="dp-space-option-title">Private</span>
							<span class="dp-space-option-desc">Nur für dich in Draw sichtbar (Standard)</span>
						</button>
						{#if canAccessTeam}
							<button
								type="button"
								role="radio"
								aria-checked={createSpace === 'team'}
								class="dp-space-option"
								class:dp-space-option--active={createSpace === 'team'}
								onclick={() => {
									createSpace = 'team';
									createFolderId = '';
								}}
							>
								<span class="dp-space-option-title">Team</span>
								<span class="dp-space-option-desc">Für alle berechtigten Team-Mitglieder sichtbar</span>
							</button>
						{/if}
					</div>
				</div>

				<div class="dp-field">
					<label for="dp-new-folder">Ordner in Draw (optional)</label>
					<select id="dp-new-folder" class="dp-select" bind:value={createFolderId}>
						<option value="">Kein Ordner (Stammebene)</option>
						{#each foldersForCreateSpace as folder (folder.id)}
							<option value={folder.id}>{folder.path}</option>
						{/each}
					</select>
				</div>

				{#if createError}
					<p class="dp-err" role="alert">{createError}</p>
				{/if}

				<div class="dp-create-footer">
					<button type="button" class="dp-footer-btn" onclick={onClose}>Abbrechen</button>
					<button
						type="submit"
						class="dp-footer-btn dp-footer-btn--primary"
						disabled={creating || !createName.trim()}
					>
						{creating ? 'Erstellt …' : 'Erstellen & zeichnen'}
					</button>
				</div>
			</form>
		{/if}
	</div>
</div>

<style>
	.draw-backdrop {
		position: fixed;
		inset: 0;
		z-index: 60;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-4);
		background-color: rgba(16, 18, 22, 0.45);
	}

	.draw-dialog {
		width: min(920px, 100%);
		max-height: min(760px, calc(100dvh - 32px));
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		color: var(--ink-primary);
		box-shadow: var(--shadow-popover);
		overflow: hidden;
	}

	.dp-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		min-height: 52px;
		padding: 10px 16px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.dp-head-left {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	.dp-head-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--accent);
	}

	.dp-title {
		font-size: 14px;
		font-weight: 600;
		color: var(--ink-primary);
		white-space: nowrap;
	}

	.dp-host {
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--ink-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.dp-head-right {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.dp-tabs {
		display: inline-flex;
		padding: 2px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-raised);
	}

	.dp-tab {
		height: 26px;
		padding: 0 11px;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.dp-tab--active {
		background-color: var(--bg-page);
		color: var(--ink-primary);
	}

	.dp-tab:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.dp-close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.dp-close:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.dp-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 12px 16px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.dp-search-box {
		position: relative;
		flex: 1 1 240px;
		display: flex;
		align-items: center;
	}

	.dp-search-icon {
		position: absolute;
		left: 10px;
		color: var(--ink-muted);
		pointer-events: none;
	}

	.dp-search {
		width: 100%;
		height: 32px;
		padding: 0 12px 0 32px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-control);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.dp-space-filter {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.dp-chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 32px;
		padding: 0 10px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12.5px;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.dp-chip:hover {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.dp-chip--active {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
		font-weight: 500;
	}

	.dp-banner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 8px 16px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12.5px;
		color: var(--status-danger);
	}

	.dp-banner-close {
		width: 24px;
		height: 24px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 0;
		background: transparent;
		cursor: pointer;
		color: inherit;
	}

	.dp-body {
		flex: 1 1 auto;
		overflow-y: auto;
		padding: 16px;
		scrollbar-width: thin;
		scrollbar-color: var(--line-hairline) transparent;
	}

	.dp-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
		gap: 16px;
	}

	.dp-card,
	.dp-skel-card {
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		overflow: hidden;
		transition: border-color 140ms var(--ease);
	}

	.dp-card:hover {
		border-color: var(--line-control);
	}

	.dp-thumb,
	.dp-skel-thumb {
		height: 140px;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 12px;
		background-color: var(--bg-subtle);
		border-bottom: 1px solid var(--line-hairline);
	}

	.dp-skel-thumb {
		animation: dp-pulse 1.4s ease-in-out infinite;
	}

	.dp-skel-meta {
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.dp-skel-line {
		display: block;
		height: 12px;
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		animation: dp-pulse 1.4s ease-in-out infinite;
	}

	.dp-skel-line--title {
		width: 68%;
	}

	.dp-skel-line--sub {
		width: 44%;
	}

	@keyframes dp-pulse {
		0%,
		100% {
			opacity: 0.55;
		}
		50% {
			opacity: 1;
		}
	}

	.dp-thumb-img {
		max-width: 100%;
		max-height: 100%;
		object-fit: contain;
	}

	:global(:root[data-theme='dark']) .dp-thumb-img {
		filter: invert(93%) hue-rotate(180deg);
	}

	.dp-thumb-empty {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.dp-card-meta {
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		flex: 1 1 auto;
	}

	.dp-card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.dp-card-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.dp-space-badge {
		flex-shrink: 0;
		padding: 2px 7px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.dp-space-badge--team {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.dp-card-sub {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--ink-muted);
		min-width: 0;
	}

	.dp-card-folder {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.dp-card-actions {
		display: grid;
		grid-template-columns: 1fr auto auto;
		gap: 6px;
		padding: 0 12px 12px;
	}

	.dp-card-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		height: 32px;
		padding: 0 10px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
		white-space: nowrap;
	}

	.dp-card-btn--span {
		grid-column: 1 / -1;
	}

	.dp-card-btn--crop {
		border-color: var(--line-control);
		background-color: var(--bg-page);
	}

	.dp-card-btn--icon {
		width: 32px;
		padding: 0;
		color: var(--ink-secondary);
	}

	.dp-card-btn:hover:not(:disabled) {
		border-color: var(--line-control);
		background-color: var(--bg-raised);
	}

	.dp-card-btn--primary {
		border-color: var(--accent);
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.dp-card-btn--primary:hover:not(:disabled) {
		background-color: var(--accent-hover);
		border-color: var(--accent-hover);
	}

	.dp-card-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.dp-state,
	.dp-empty {
		padding: 40px 24px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: 14px;
		font-size: 13.5px;
		color: var(--ink-secondary);
	}

	.dp-state-actions {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.dp-err {
		font-size: 13px;
		color: var(--status-danger);
	}

	.dp-create-form {
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 18px;
		max-width: 560px;
	}

	.dp-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.dp-field label,
	.dp-field-label {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.dp-input,
	.dp-select {
		height: 34px;
		padding: 0 12px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-control);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.dp-space-choices {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: 10px;
	}

	.dp-space-option {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		padding: 12px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		text-align: left;
		cursor: pointer;
	}

	.dp-space-option:hover {
		border-color: var(--line-control);
	}

	.dp-space-option--active {
		border-color: var(--accent);
		background-color: var(--accent-soft);
	}

	.dp-space-option-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.dp-space-option-desc {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.dp-create-footer {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		padding-top: 6px;
	}

	.dp-footer-btn {
		height: 32px;
		padding: 0 14px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.dp-footer-btn:hover:not(:disabled) {
		border-color: var(--line-control);
		background-color: var(--bg-subtle);
	}

	.dp-footer-btn--primary {
		border-color: var(--accent);
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.dp-footer-btn--primary:hover:not(:disabled) {
		border-color: var(--accent-hover);
		background-color: var(--accent-hover);
	}

	.dp-footer-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	button:focus-visible,
	a:focus-visible,
	input:focus-visible,
	select:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (prefers-reduced-motion: reduce) {
		.dp-skel-thumb,
		.dp-skel-line {
			animation: none;
		}
	}
</style>
