<script lang="ts">
	import type { FolderTreeNode } from '#lib/folders';
	import type { Post } from '#lib/server/db';
	import type { ArticleStatsSummary } from '#lib/analyticsTypes';
	import { SECTION_CONFIGS, SECTION_SHORT_CODES, hasUpdateDraft, statusLabel } from '#lib/contentModel';
	import CmsExplorerTree from './CmsExplorerTree.svelte';

	let {
		nodes,
		postsByFolder,
		selectedPostId,
		selectedFolderId,
		expandedIds,
		forceExpand = false,
		dragOverFolderId,
		editingFolderId,
		creatingParentId,
		renameDraft,
		newChildName,
		onSelectFolder,
		onSelectPost,
		onToggleExpand,
		onCreatePostInFolder,
		onStartCreateChild,
		onSubmitCreateChild,
		onCancelCreateChild,
		onStartRename,
		onSubmitRename,
		onCancelRename,
		onDeleteFolder,
		onDropPost,
		onDropFolder,
		onDragOverFolder,
		onDragLeaveFolder,
		onRenameDraftChange,
		onNewChildNameChange,
		articleStatsById = {}
	}: {
		nodes: FolderTreeNode[];
		postsByFolder: Map<number | null, Post[]>;
		selectedPostId: number | null;
		selectedFolderId: number | 'all' | 'unfiled';
		expandedIds: Set<number>;
		forceExpand?: boolean;
		dragOverFolderId: number | 'unfiled' | null;
		editingFolderId: number | null;
		creatingParentId: number | null;
		renameDraft: string;
		newChildName: string;
		onSelectFolder: (id: number) => void;
		onSelectPost: (post: Post) => void;
		onToggleExpand: (id: number) => void;
		onCreatePostInFolder: (folderId: number) => void;
		onStartCreateChild: (parentId: number) => void;
		onSubmitCreateChild: (parentId: number) => void;
		onCancelCreateChild: () => void;
		onStartRename: (id: number, currentName: string) => void;
		onSubmitRename: (id: number) => void;
		onCancelRename: () => void;
		onDeleteFolder: (id: number, name: string) => void;
		onDropPost: (postId: number, folderId: number) => void;
		onDropFolder: (sourceFolderId: number, targetFolderId: number) => void;
		onDragOverFolder: (folderId: number) => void;
		onDragLeaveFolder: () => void;
		onRenameDraftChange: (v: string) => void;
		onNewChildNameChange: (v: string) => void;
		articleStatsById?: Record<number, ArticleStatsSummary>;
	} = $props();

	const numberFmt = new Intl.NumberFormat('de-DE');

	function formatCompactViews(count: number): string {
		if (count >= 10000) return `${Math.round(count / 1000)}k`;
		if (count >= 1000) return `${(count / 1000).toFixed(1).replace('.', ',')}k`;
		return String(count);
	}

	function autofocus(node: HTMLInputElement) {
		node.focus();
		node.select();
	}

	function hasMatchingEntries(node: FolderTreeNode): boolean {
		if ((postsByFolder.get(node.folder.id)?.length ?? 0) > 0) return true;
		return node.children.some((c) => hasMatchingEntries(c));
	}

	function visibleChildCount(node: FolderTreeNode): number {
		let count = postsByFolder.get(node.folder.id)?.length ?? 0;
		for (const c of node.children) count += visibleChildCount(c);
		return count;
	}
</script>

{#each nodes as node (node.folder.id)}
	{@const directPosts = postsByFolder.get(node.folder.id) ?? []}
	{@const shouldShow = !forceExpand || hasMatchingEntries(node)}
	{#if shouldShow}
		{@const isExpanded = forceExpand || expandedIds.has(node.folder.id)}
		{@const isFolderSelected = selectedFolderId === node.folder.id}
		{@const isDragTarget = dragOverFolderId === node.folder.id}
		{@const hasInner = node.children.length > 0 || directPosts.length > 0}
		{@const shownCount = forceExpand ? visibleChildCount(node) : node.totalCount}
		<li class="ex-node">
			<div
				class="ex-folder-row"
				class:ex-folder-row--active={isFolderSelected}
				class:ex-folder-row--drop={isDragTarget}
				style="padding-left: {4 + node.depth * 14}px;"
				role="group"
				aria-label="Ordner {node.folder.name}"
				draggable={editingFolderId !== node.folder.id}
				ondragstart={(e) => {
					e.stopPropagation();
					e.dataTransfer?.setData('application/x-nyxta-folder-id', String(node.folder.id));
					if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
				}}
				ondragend={() => onDragLeaveFolder()}
				ondragover={(e) => {
					const types = e.dataTransfer?.types;
					if (
						types?.includes('application/x-nyxta-post-id') ||
						types?.includes('application/x-nyxta-folder-id')
					) {
						e.preventDefault();
						e.stopPropagation();
						onDragOverFolder(node.folder.id);
					}
				}}
				ondragleave={() => onDragLeaveFolder()}
				ondrop={(e) => {
					const postRaw = e.dataTransfer?.getData('application/x-nyxta-post-id');
					if (postRaw) {
						e.preventDefault();
						e.stopPropagation();
						const postId = Number.parseInt(postRaw, 10);
						if (Number.isFinite(postId)) onDropPost(postId, node.folder.id);
						return;
					}
					const folderRaw = e.dataTransfer?.getData('application/x-nyxta-folder-id');
					if (folderRaw) {
						e.preventDefault();
						e.stopPropagation();
						const srcId = Number.parseInt(folderRaw, 10);
						if (Number.isFinite(srcId) && srcId !== node.folder.id) {
							onDropFolder(srcId, node.folder.id);
						}
					}
				}}
			>
				{#if hasInner}
					<button
						type="button"
						class="ex-caret"
						aria-expanded={isExpanded}
						onclick={() => onToggleExpand(node.folder.id)}
						aria-label={isExpanded ? 'Ordner einklappen' : 'Ordner ausklappen'}
					>
						<svg
							width="12"
							height="12"
							viewBox="0 0 12 12"
							fill="none"
							class="ex-chevron"
							class:ex-chevron--open={isExpanded}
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
					</button>
				{:else}
					<span class="ex-caret-spacer" aria-hidden="true"></span>
				{/if}

				{#if editingFolderId === node.folder.id}
					<form
						class="ex-inline-form"
						onsubmit={(e) => {
							e.preventDefault();
							onSubmitRename(node.folder.id);
						}}
					>
						<input
							type="text"
							class="ex-inline-input"
							use:autofocus
							value={renameDraft}
							oninput={(e) => onRenameDraftChange(e.currentTarget.value)}
							onkeydown={(e) => {
								if (e.key === 'Escape') onCancelRename();
							}}
							aria-label="Ordner umbenennen"
						/>
						<button type="submit" class="ex-mini-ok" aria-label="Speichern">
							<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path
									d="M3.5 8.5l3 3 6-6.5"
									stroke="currentColor"
									stroke-width="1.8"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
							</svg>
						</button>
						<button
							type="button"
							class="ex-mini-cancel"
							aria-label="Abbrechen"
							onclick={onCancelRename}
						>
							<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path
									d="M4.5 4.5l7 7M11.5 4.5l-7 7"
									stroke="currentColor"
									stroke-width="1.7"
									stroke-linecap="round"
								/>
							</svg>
						</button>
					</form>
				{:else}
					<button
						type="button"
						class="ex-folder-btn"
						aria-pressed={isFolderSelected}
						onclick={() => {
							onSelectFolder(node.folder.id);
							if (hasInner && !isExpanded) onToggleExpand(node.folder.id);
						}}
					>
						<svg class="ex-folder-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M2 4.5a1 1 0 0 1 1-1h3.2l1.3 1.4H13a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-8Z"
								stroke="currentColor"
								stroke-width="1.35"
								stroke-linejoin="round"
							/>
						</svg>
						<span class="ex-folder-name" title={node.folder.name}>{node.folder.name}</span>
						<span class="tabular ex-count">{shownCount}</span>
					</button>

					<div class="ex-actions">
						<button
							type="button"
							class="ex-act"
							title="Neuen Eintrag in „{node.folder.name}“ anlegen"
							aria-label="Neuer Eintrag in {node.folder.name}"
							onclick={() => onCreatePostInFolder(node.folder.id)}
						>
							<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path d="M8 3.25v9.5M3.25 8h9.5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" />
							</svg>
						</button>
						<button
							type="button"
							class="ex-act"
							title="Unterordner in „{node.folder.name}“ anlegen"
							aria-label="Unterordner in {node.folder.name} anlegen"
							onclick={() => onStartCreateChild(node.folder.id)}
						>
							<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path d="M2 4.5a1 1 0 0 1 1-1h3l1.2 1.2H13a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-7.2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
								<path d="M8 6.8v3.8M6.1 8.7h3.8" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
							</svg>
						</button>
						<button
							type="button"
							class="ex-act"
							title="Ordner umbenennen"
							aria-label="{node.folder.name} umbenennen"
							onclick={() => onStartRename(node.folder.id, node.folder.name)}
						>
							<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path
									d="M11.2 2.8a1.4 1.4 0 0 1 2 2L5.8 12.2 3 13l.8-2.8 7.4-7.4Z"
									stroke="currentColor"
									stroke-width="1.3"
									stroke-linejoin="round"
								/>
							</svg>
						</button>
						<button
							type="button"
							class="ex-act ex-act--danger"
							title="Ordner löschen"
							aria-label="{node.folder.name} löschen"
							onclick={() => onDeleteFolder(node.folder.id, node.folder.name)}
						>
							<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path
									d="M3.5 4.5h9M6 4.5V3h4v1.5M5 4.5l.6 8.2a1 1 0 0 0 1 .8h2.8a1 1 0 0 0 1-.8l.6-8.2"
									stroke="currentColor"
									stroke-width="1.3"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
							</svg>
						</button>
					</div>
				{/if}
			</div>

			{#if creatingParentId === node.folder.id}
				<form
					class="ex-child-create"
					style="padding-left: {24 + node.depth * 14}px;"
					onsubmit={(e) => {
						e.preventDefault();
						onSubmitCreateChild(node.folder.id);
					}}
				>
					<input
						type="text"
						class="ex-inline-input"
						use:autofocus
						value={newChildName}
						oninput={(e) => onNewChildNameChange(e.currentTarget.value)}
						onkeydown={(e) => {
							if (e.key === 'Escape') onCancelCreateChild();
						}}
						placeholder="Unterordnername …"
						aria-label="Unterordnername"
					/>
					<button type="submit" class="ex-mini-ok" aria-label="Anlegen">
						<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M3.5 8.5l3 3 6-6.5"
								stroke="currentColor"
								stroke-width="1.8"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
					</button>
					<button
						type="button"
						class="ex-mini-cancel"
						aria-label="Abbrechen"
						onclick={onCancelCreateChild}
					>
						<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M4.5 4.5l7 7M11.5 4.5l-7 7"
								stroke="currentColor"
								stroke-width="1.7"
								stroke-linecap="round"
							/>
						</svg>
					</button>
				</form>
			{/if}

			{#if isExpanded && (node.children.length > 0 || directPosts.length > 0)}
				<ul class="ex-branch" role="group">
					{#if node.children.length > 0}
						<CmsExplorerTree
							nodes={node.children}
							{postsByFolder}
							{selectedPostId}
							{selectedFolderId}
							{expandedIds}
							{forceExpand}
							{dragOverFolderId}
							{editingFolderId}
							{creatingParentId}
							{renameDraft}
							{newChildName}
							{onSelectFolder}
							{onSelectPost}
							{onToggleExpand}
							{onCreatePostInFolder}
							{onStartCreateChild}
							{onSubmitCreateChild}
							{onCancelCreateChild}
							{onStartRename}
							{onSubmitRename}
							{onCancelRename}
							{onDeleteFolder}
							{onDropPost}
							{onDropFolder}
							{onDragOverFolder}
							{onDragLeaveFolder}
							{onRenameDraftChange}
							{onNewChildNameChange}
							{articleStatsById}
						/>
					{/if}

					{#each directPosts as post (post.id)}
						{@const postHasDraft = hasUpdateDraft(post)}
						{@const displayTitle = (postHasDraft ? post.draft_revision.title : post.title) || 'Ohne Titel'}
						{@const stat = articleStatsById[post.id]}
						<li class="ex-file-node">
							<button
								type="button"
								class="ex-file-row"
								class:ex-file-row--active={post.id === selectedPostId}
								style="padding-left: {24 + node.depth * 14}px;"
								aria-current={post.id === selectedPostId ? 'true' : undefined}
								draggable="true"
								ondragstart={(e) => {
									e.stopPropagation();
									e.dataTransfer?.setData('application/x-nyxta-post-id', String(post.id));
									if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
								}}
								ondragend={() => onDragLeaveFolder()}
								onclick={() => onSelectPost(post)}
							>
								<span
									class="ex-type-badge ex-type-badge--{post.type} mono"
									title={SECTION_CONFIGS[post.type].singular}
								>
									{SECTION_SHORT_CODES[post.type]}
								</span>
								<span class="ex-file-title" title={displayTitle}>
									{displayTitle}
								</span>
								{#if stat && (post.status === 'published' || stat.totalViews > 0)}
									<span
										class="ex-file-views tabular"
										class:ex-file-views--active={stat.last7dViews > 0}
										title="{numberFmt.format(stat.totalViews)} Aufrufe gesamt · {numberFmt.format(stat.last7dViews)} in den letzten 7 Tagen (Vorwoche: {numberFmt.format(stat.prev7dViews)})"
									>
										{formatCompactViews(stat.totalViews)}
									</span>
								{/if}
								<span
									class="ex-status-dot"
									class:ex-status-dot--live={post.status === 'published' && !postHasDraft}
									class:ex-status-dot--update={postHasDraft}
									class:ex-status-dot--review={post.status === 'review'}
									class:ex-status-dot--draft={post.status === 'draft'}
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
	{/if}
{/each}

<style>
	.ex-node,
	.ex-file-node {
		list-style: none;
	}

	.ex-branch {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.ex-folder-row {
		position: relative;
		display: flex;
		align-items: center;
		gap: 2px;
		min-height: 30px;
		padding-right: 4px;
		border-radius: var(--radius-xs);
		transition: background-color 120ms var(--ease);
	}

	.ex-folder-row:hover {
		background-color: var(--bg-raised);
	}

	.ex-folder-row--active {
		background-color: var(--bg-page);
		box-shadow: inset 2px 0 0 var(--accent);
	}

	.ex-folder-row--drop {
		background-color: var(--accent-soft);
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.ex-caret,
	.ex-caret-spacer {
		flex: none;
		width: 20px;
		height: 24px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}

	.ex-caret {
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--ink-muted);
		border-radius: var(--radius-xs);
		cursor: pointer;
	}

	.ex-caret:hover {
		color: var(--ink-primary);
		background-color: var(--bg-page);
	}

	.ex-chevron {
		transition: transform 150ms var(--ease);
	}

	.ex-chevron--open {
		transform: rotate(90deg);
	}

	.ex-folder-btn {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 6px;
		height: 28px;
		padding: 0 4px 0 2px;
		border: 0;
		background: transparent;
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-secondary);
		text-align: left;
		cursor: pointer;
	}

	.ex-folder-row:hover .ex-folder-btn,
	.ex-folder-row--active .ex-folder-btn {
		color: var(--ink-primary);
	}

	.ex-folder-icon {
		flex: none;
		color: var(--ink-muted);
	}

	.ex-folder-row--active .ex-folder-icon {
		color: var(--accent);
	}

	.ex-folder-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ex-count {
		flex: none;
		font-size: 11px;
		color: var(--ink-muted);
	}

	.ex-actions {
		position: absolute;
		right: 4px;
		top: 50%;
		transform: translateY(-50%);
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding-left: 8px;
		background-color: var(--bg-raised);
		opacity: 0;
		pointer-events: none;
		transition: opacity 120ms var(--ease);
	}

	.ex-folder-row--active .ex-actions {
		background-color: var(--bg-page);
	}

	.ex-folder-row:hover .ex-actions,
	.ex-folder-row:focus-within .ex-actions {
		opacity: 1;
		pointer-events: auto;
	}

	.ex-folder-row:hover .ex-count,
	.ex-folder-row:focus-within .ex-count {
		opacity: 0;
	}

	@media (hover: none), (pointer: coarse) {
		.ex-actions {
			position: static;
			transform: none;
			padding-left: 0;
			background: transparent;
			opacity: 1;
			pointer-events: auto;
		}
		.ex-folder-row:hover .ex-count,
		.ex-folder-row:focus-within .ex-count {
			opacity: 1;
		}
	}

	.ex-act {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.ex-act:hover {
		background-color: var(--bg-page);
		color: var(--ink-primary);
	}

	.ex-act--danger:hover {
		color: var(--status-danger);
	}

	.ex-file-row {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 28px;
		padding: 3px 8px 3px 24px;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12.5px;
		color: var(--ink-secondary);
		text-align: left;
		cursor: pointer;
		transition: background-color 120ms var(--ease);
	}

	.ex-file-row:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.ex-file-row--active {
		background-color: var(--accent-soft);
		color: var(--ink-primary);
		font-weight: 500;
		box-shadow: inset 2px 0 0 var(--accent);
	}

	.ex-type-badge {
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
		letter-spacing: 0.02em;
		color: var(--ink-muted);
	}

	.ex-type-badge--use-case {
		border-color: var(--accent);
		color: var(--accent);
	}

	.ex-type-badge--regel {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.ex-file-title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ex-file-views {
		flex: none;
		font-size: 11px;
		font-weight: 500;
		color: var(--ink-muted);
	}

	.ex-file-views--active {
		color: var(--ink-secondary);
	}

	.ex-status-dot {
		flex: none;
		width: 6px;
		height: 6px;
		border-radius: 999px;
		background-color: var(--ink-muted);
	}

	.ex-status-dot--live {
		background-color: var(--status-live, #16a34a);
	}

	.ex-status-dot--review {
		background-color: #d97706;
	}

	.ex-status-dot--update {
		background-color: var(--accent);
	}

	.ex-status-dot--draft {
		background-color: var(--status-draft, var(--ink-muted));
	}

	.ex-inline-form,
	.ex-child-create {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 3px 4px 3px 0;
	}

	.ex-inline-input {
		flex: 1;
		min-width: 0;
		height: 26px;
		padding: 0 8px;
		border: 1px solid var(--accent);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12.5px;
		color: var(--ink-primary);
	}

	.ex-mini-ok,
	.ex-mini-cancel {
		flex: none;
		width: 26px;
		height: 26px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.ex-mini-ok {
		border-color: var(--accent);
		color: var(--accent);
	}

	.ex-caret:focus-visible,
	.ex-folder-btn:focus-visible,
	.ex-file-row:focus-visible,
	.ex-act:focus-visible,
	.ex-inline-input:focus-visible,
	.ex-mini-ok:focus-visible,
	.ex-mini-cancel:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}
</style>
