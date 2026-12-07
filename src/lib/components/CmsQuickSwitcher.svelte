<script lang="ts">
	import { onMount } from 'svelte';
	import type { Folder, Post } from '#lib/server/db';
	import { buildFolderBreadcrumb } from '#lib/folders';
	import { formatIssueNumber } from '#lib/slug';

	export interface QuickAction {
		id: string;
		label: string;
		hint?: string;
		shortcut?: string;
		keywords: string[];
		run: () => void;
	}

	type PaletteEntry =
		| { kind: 'post'; id: string; post: Post; folderPath: string }
		| { kind: 'action'; id: string; action: QuickAction };

	let {
		posts,
		folders,
		selectedPostId,
		actions,
		onSelectPost,
		onClose
	}: {
		posts: Post[];
		folders: Folder[];
		selectedPostId: number | null;
		actions: QuickAction[];
		onSelectPost: (post: Post) => void;
		onClose: () => void;
	} = $props();

	let query = $state('');
	let activeIndex = $state(0);
	let inputEl: HTMLInputElement | undefined = $state();
	let listEl: HTMLDivElement | undefined = $state();

	const matchedPosts = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const sorted = [...posts].sort(
			(a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
		);
		if (!q) return sorted.slice(0, 6);
		return sorted
			.filter((p) => {
				const folderPath = buildFolderBreadcrumb(p.folder_id, folders) || '';
				return (
					p.title.toLowerCase().includes(q) ||
					p.slug.toLowerCase().includes(q) ||
					p.topic.toLowerCase().includes(q) ||
					folderPath.toLowerCase().includes(q) ||
					(p.tags ?? []).some((t) => t.toLowerCase().includes(q))
				);
			})
			.slice(0, 12);
	});

	const matchedActions = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (!q) return actions;
		return actions.filter(
			(a) =>
				a.label.toLowerCase().includes(q) ||
				(a.hint || '').toLowerCase().includes(q) ||
				a.keywords.some((k) => k.toLowerCase().includes(q))
		);
	});

	const entries = $derived.by<PaletteEntry[]>(() => {
		const out: PaletteEntry[] = [];
		for (const post of matchedPosts) {
			out.push({
				kind: 'post',
				id: `post-${post.id}`,
				post,
				folderPath: buildFolderBreadcrumb(post.folder_id, folders) || ''
			});
		}
		for (const action of matchedActions) {
			out.push({
				kind: 'action',
				id: `action-${action.id}`,
				action
			});
		}
		return out;
	});

	$effect(() => {
		void query;
		activeIndex = 0;
	});

	$effect(() => {
		const idx = activeIndex;
		if (!listEl) return;
		const el = listEl.querySelector<HTMLElement>(`[data-qs-idx="${idx}"]`);
		el?.scrollIntoView({ block: 'nearest' });
	});

	function executeEntry(entry: PaletteEntry | undefined) {
		if (!entry) return;
		onClose();
		if (entry.kind === 'post') {
			onSelectPost(entry.post);
		} else {
			entry.action.run();
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			onClose();
			return;
		}
		if (entries.length === 0) return;
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			activeIndex = (activeIndex + 1) % entries.length;
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			activeIndex = (activeIndex - 1 + entries.length) % entries.length;
		} else if (e.key === 'Enter') {
			e.preventDefault();
			executeEntry(entries[activeIndex] ?? entries[0]);
		}
	}

	onMount(() => {
		inputEl?.focus();
	});
</script>

<div class="qs-backdrop" role="presentation" onclick={onClose}>
	<div
		class="qs-dialog"
		role="dialog"
		aria-modal="true"
		aria-label="Schnellzugriff"
		tabindex="-1"
		onclick={(e) => e.stopPropagation()}
		onkeydown={handleKeydown}
	>
		<div class="qs-search-row">
			<svg class="qs-search-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
				<circle cx="7.2" cy="7.2" r="4.7" stroke="currentColor" stroke-width="1.5" />
				<path d="M10.8 10.8L13.8 13.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
			</svg>
			<input
				bind:this={inputEl}
				type="search"
				class="qs-input"
				bind:value={query}
				placeholder="Beitrag öffnen oder Aktion suchen …"
				aria-label="Beitrag oder Aktion suchen"
				aria-autocomplete="list"
				aria-controls="qs-listbox"
			/>
			<kbd class="kbd">Esc</kbd>
		</div>

		<div id="qs-listbox" class="qs-results" role="listbox" aria-label="Suchergebnisse" bind:this={listEl}>
			{#if entries.length === 0}
				<div class="qs-empty">
					Keine Beiträge oder Aktionen für „{query.trim()}“ gefunden.
				</div>
			{:else}
				{#if matchedPosts.length > 0}
					<div class="qs-group-label">{query.trim() ? 'Beiträge' : 'Zuletzt bearbeitet'}</div>
					{#each matchedPosts as post, idx (post.id)}
						{@const folderPath = buildFolderBreadcrumb(post.folder_id, folders)}
						{@const isSelected = idx === activeIndex}
						<button
							type="button"
							role="option"
							aria-selected={isSelected}
							data-qs-idx={idx}
							class="qs-item"
							class:qs-item--active={isSelected}
							onmouseenter={() => (activeIndex = idx)}
							onclick={() => executeEntry(entries[idx])}
						>
							<span
								class="qs-status-dot"
								class:qs-status-dot--live={post.status === 'published'}
								class:qs-status-dot--draft={post.status === 'draft'}
								aria-hidden="true"
							></span>
							<span class="qs-item-main">
								<span class="qs-item-title">
									{post.title || 'Ohne Titel'}
									{#if post.id === selectedPostId}
										<span class="qs-current-tag">Offen</span>
									{/if}
								</span>
								{#if folderPath || post.topic}
									<span class="qs-item-sub">
										{folderPath ? `${folderPath} · ${post.topic}` : post.topic}
									</span>
								{/if}
							</span>
							<span class="tabular qs-item-meta">
								{post.issue_number ? formatIssueNumber(post.issue_number) : 'Entwurf'}
							</span>
						</button>
					{/each}
				{/if}

				{#if matchedActions.length > 0}
					<div class="qs-group-label">Aktionen</div>
					{#each matchedActions as action, actionIdx (action.id)}
						{@const globalIdx = matchedPosts.length + actionIdx}
						{@const isSelected = globalIdx === activeIndex}
						<button
							type="button"
							role="option"
							aria-selected={isSelected}
							data-qs-idx={globalIdx}
							class="qs-item"
							class:qs-item--active={isSelected}
							onmouseenter={() => (activeIndex = globalIdx)}
							onclick={() => executeEntry(entries[globalIdx])}
						>
							<span class="qs-item-main">
								<span class="qs-item-title">{action.label}</span>
								{#if action.hint}
									<span class="qs-item-sub">{action.hint}</span>
								{/if}
							</span>
							{#if action.shortcut}
								<kbd class="kbd">{action.shortcut}</kbd>
							{/if}
						</button>
					{/each}
				{/if}
			{/if}
		</div>

		<footer class="qs-foot">
			<span><kbd class="kbd">↑</kbd> <kbd class="kbd">↓</kbd> Auswählen</span>
			<span><kbd class="kbd">Enter</kbd> Ausführen</span>
			<span><kbd class="kbd">Esc</kbd> Schließen</span>
		</footer>
	</div>
</div>

<style>
	.qs-backdrop {
		position: fixed;
		inset: 0;
		z-index: 60;
		display: flex;
		align-items: flex-start;
		justify-content: center;
		padding: 12vh 16px 24px;
		background-color: rgba(16, 18, 22, 0.36);
	}

	.qs-dialog {
		width: 100%;
		max-width: 560px;
		max-height: 70vh;
		display: flex;
		flex-direction: column;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		box-shadow: var(--shadow-popover);
		overflow: hidden;
	}

	.qs-search-row {
		flex: none;
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		gap: 12px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.qs-search-icon {
		flex: none;
		color: var(--ink-muted);
	}

	.qs-input {
		flex: 1;
		min-width: 0;
		height: 100%;
		border: 0;
		background: transparent;
		font-size: 14px;
		color: var(--ink-primary);
		outline: none;
	}

	.qs-input::placeholder {
		color: var(--ink-muted);
	}

	.qs-results {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 8px;
		display: flex;
		flex-direction: column;
		gap: 2px;
		scrollbar-width: thin;
		scrollbar-color: var(--line-hairline) transparent;
	}

	.qs-group-label {
		padding: 8px 8px 4px;
		font-size: 11.5px;
		font-weight: 600;
		color: var(--ink-muted);
	}

	.qs-group-label:first-child {
		padding-top: 4px;
	}

	.qs-item {
		width: 100%;
		min-height: 40px;
		padding: 8px 10px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		display: flex;
		align-items: center;
		gap: 10px;
		text-align: left;
		cursor: pointer;
	}

	.qs-item--active {
		background-color: var(--bg-subtle);
		border-color: var(--line-hairline);
	}

	.qs-status-dot {
		flex: none;
		width: 7px;
		height: 7px;
		border-radius: 50%;
	}

	.qs-status-dot--live {
		background-color: var(--status-live);
	}

	.qs-status-dot--draft {
		background-color: var(--status-draft);
	}

	.qs-item-main {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.qs-item-title {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.qs-current-tag {
		flex: none;
		padding: 1px 6px;
		border-radius: var(--radius-xs);
		background-color: var(--accent-soft);
		color: var(--accent);
		font-size: 11px;
		font-weight: 500;
	}

	.qs-item-sub {
		font-size: 12px;
		color: var(--ink-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.qs-item-meta {
		flex: none;
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-muted);
	}

	.qs-empty {
		padding: 24px 12px;
		text-align: center;
		font-size: 13px;
		color: var(--ink-muted);
	}

	.qs-foot {
		flex: none;
		padding: 8px 16px;
		border-top: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 16px;
		font-size: 11.5px;
		color: var(--ink-muted);
	}

	.qs-foot span {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
</style>
