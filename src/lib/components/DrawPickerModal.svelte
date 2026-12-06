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
		onOpenEmbed
	}: {
		drawPublicUrl: string;
		targetLabel?: string;
		onClose: () => void;
		onImportSnapshot: (snapshot: DrawSnapshotResponse) => void;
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
				<h2 id="draw-picker-title" class="dp-title">Draw · {targetLabel}</h2>
				<span class="dp-host mono">{drawPublicUrl.replace(/^https?:\/\//, '')}</span>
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
				<button type="button" class="dp-close" aria-label="Schließen" onclick={onClose}>×</button>
			</div>
		</header>

		{#if loading}
			<div class="dp-state">
				<p class="dp-muted">Drawings werden geladen …</p>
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
				<input
					bind:this={searchInputEl}
					type="search"
					class="dp-search"
					bind:value={query}
					placeholder="Drawings nach Name oder Ordner filtern …"
					aria-label="Drawings filtern"
				/>
				<div class="dp-space-filter" role="group" aria-label="Space filtern">
					<button
						type="button"
						class="dp-chip"
						class:dp-chip--active={spaceFilter === 'all'}
						aria-pressed={spaceFilter === 'all'}
						onclick={() => (spaceFilter = 'all')}
					>
						Alle ({drawings.length})
					</button>
					<button
						type="button"
						class="dp-chip"
						class:dp-chip--active={spaceFilter === 'private'}
						aria-pressed={spaceFilter === 'private'}
						onclick={() => (spaceFilter = 'private')}
					>
						Private ({drawings.filter((d) => d.space === 'private').length})
					</button>
					{#if canAccessTeam}
						<button
							type="button"
							class="dp-chip"
							class:dp-chip--active={spaceFilter === 'team'}
							aria-pressed={spaceFilter === 'team'}
							onclick={() => (spaceFilter = 'team')}
						>
							Team ({drawings.filter((d) => d.space === 'team').length})
						</button>
					{/if}
				</div>
			</div>

			{#if actionNotice}
				<div class="dp-banner" role="alert">
					<span>{actionNotice}</span>
					<button type="button" class="dp-banner-close" onclick={() => (actionNotice = '')}>
						×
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
										<span class="dp-thumb-empty mono">Leeres Drawing</span>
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
											class="dp-space-badge mono"
											class:dp-space-badge--team={drawing.space === 'team'}
										>
											{drawing.space === 'team' ? 'Team' : 'Private'}
										</span>
									</div>
									<div class="dp-card-sub mono">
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
										class="dp-card-btn"
										disabled={importingId !== null}
										onclick={() => onOpenEmbed(drawing)}
									>
										Bearbeiten
									</button>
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
					<button type="button" class="btn btn--ghost" onclick={onClose}>Abbrechen</button>
					<button
						type="submit"
						class="btn btn--primary"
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
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		color: var(--ink-primary);
		overflow: hidden;
	}

	.dp-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		padding: var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.dp-head-left {
		display: flex;
		align-items: baseline;
		gap: var(--space-3);
		min-width: 0;
	}

	.dp-title {
		font-size: 14px;
		font-weight: 600;
		color: var(--ink-primary);
		white-space: nowrap;
	}

	.dp-host {
		font-size: 11px;
		color: var(--ink-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.dp-head-right {
		display: flex;
		align-items: center;
		gap: var(--space-3);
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
		padding: 0 10px;
		border: none;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12px;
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
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		color: var(--ink-secondary);
		font-size: 16px;
		line-height: 1;
		cursor: pointer;
	}

	.dp-close:hover {
		border-color: var(--line-strong);
		color: var(--ink-primary);
	}

	.dp-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--line-hairline);
	}

	.dp-search {
		flex: 1 1 240px;
		height: 32px;
		padding: 0 var(--space-3);
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.dp-space-filter {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.dp-chip {
		height: 28px;
		padding: 0 10px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		color: var(--ink-secondary);
		cursor: pointer;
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
		gap: var(--space-3);
		padding: var(--space-2) var(--space-4);
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		color: var(--status-danger);
	}

	.dp-banner-close {
		border: none;
		background: transparent;
		font-size: 15px;
		cursor: pointer;
		color: inherit;
	}

	.dp-body {
		flex: 1 1 auto;
		overflow-y: auto;
		padding: var(--space-4);
	}

	.dp-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
		gap: var(--space-4);
	}

	.dp-card {
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		overflow: hidden;
	}

	.dp-thumb {
		height: 140px;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-3);
		background-color: var(--bg-subtle);
		border-bottom: 1px solid var(--line-hairline);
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
		font-size: 11px;
		color: var(--ink-muted);
	}

	.dp-card-meta {
		padding: var(--space-3);
		display: flex;
		flex-direction: column;
		gap: 4px;
		flex: 1 1 auto;
	}

	.dp-card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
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
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 10px;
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
		font-size: 11px;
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
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
		padding: 0 var(--space-3) var(--space-3);
	}

	.dp-card-btn {
		height: 30px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.dp-card-btn:hover:not(:disabled) {
		border-color: var(--line-strong);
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
		opacity: 0.5;
		cursor: not-allowed;
	}

	.dp-state,
	.dp-empty {
		padding: var(--space-10) var(--space-6);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--space-4);
	}

	.dp-state-actions {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.dp-muted {
		font-size: 13px;
		color: var(--ink-muted);
	}

	.dp-err {
		font-size: 13px;
		color: var(--status-danger);
	}

	.dp-create-form {
		padding: var(--space-6);
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		max-width: 560px;
	}

	.dp-field {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.dp-field label,
	.dp-field-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.dp-input,
	.dp-select {
		height: 36px;
		padding: 0 var(--space-3);
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.dp-space-choices {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: var(--space-3);
	}

	.dp-space-option {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		padding: var(--space-3);
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		text-align: left;
		cursor: pointer;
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
		gap: var(--space-3);
		padding-top: var(--space-2);
	}

	button:focus-visible,
	a:focus-visible,
	input:focus-visible,
	select:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
