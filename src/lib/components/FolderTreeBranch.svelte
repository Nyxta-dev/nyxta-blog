<script lang="ts">
	import type { FolderTreeNode } from '#lib/folders';
	import FolderTreeBranch from './FolderTreeBranch.svelte';

	let {
		nodes,
		selectedFolderId,
		expandedIds,
		dragOverFolderId,
		editingFolderId,
		creatingParentId,
		renameDraft,
		newChildName,
		onSelect,
		onToggleExpand,
		onStartCreateChild,
		onSubmitCreateChild,
		onCancelCreateChild,
		onStartRename,
		onSubmitRename,
		onCancelRename,
		onDeleteFolder,
		onDropPost,
		onDragOverFolder,
		onDragLeaveFolder,
		onRenameDraftChange,
		onNewChildNameChange
	}: {
		nodes: FolderTreeNode[];
		selectedFolderId: number | 'all' | 'unfiled';
		expandedIds: Set<number>;
		dragOverFolderId: number | 'unfiled' | null;
		editingFolderId: number | null;
		creatingParentId: number | null;
		renameDraft: string;
		newChildName: string;
		onSelect: (id: number) => void;
		onToggleExpand: (id: number) => void;
		onStartCreateChild: (parentId: number) => void;
		onSubmitCreateChild: (parentId: number) => void;
		onCancelCreateChild: () => void;
		onStartRename: (id: number, currentName: string) => void;
		onSubmitRename: (id: number) => void;
		onCancelRename: () => void;
		onDeleteFolder: (id: number, name: string) => void;
		onDropPost: (postId: number, folderId: number) => void;
		onDragOverFolder: (folderId: number) => void;
		onDragLeaveFolder: () => void;
		onRenameDraftChange: (v: string) => void;
		onNewChildNameChange: (v: string) => void;
	} = $props();

	function autofocus(node: HTMLInputElement) {
		node.focus();
		node.select();
	}
</script>

{#each nodes as node (node.folder.id)}
	{@const isExpanded = expandedIds.has(node.folder.id)}
	{@const isSelected = selectedFolderId === node.folder.id}
	{@const isDragTarget = dragOverFolderId === node.folder.id}
	{@const hasChildren = node.children.length > 0}
	<li class="ft-node">
		<div
			class="ft-row"
			class:ft-row--active={isSelected}
			class:ft-row--drop={isDragTarget}
			style="padding-left: {4 + node.depth * 14}px;"
			role="group"
			aria-label="Ordner {node.folder.name}"
			ondragover={(e) => {
				if (e.dataTransfer?.types.includes('application/x-nyxta-post-id')) {
					e.preventDefault();
					onDragOverFolder(node.folder.id);
				}
			}}
			ondragleave={() => onDragLeaveFolder()}
			ondrop={(e) => {
				const raw = e.dataTransfer?.getData('application/x-nyxta-post-id');
				if (raw) {
					e.preventDefault();
					const postId = Number.parseInt(raw, 10);
					if (Number.isFinite(postId)) onDropPost(postId, node.folder.id);
				}
			}}
		>
			{#if hasChildren}
				<button
					type="button"
					class="ft-caret"
					aria-expanded={isExpanded}
					onclick={() => onToggleExpand(node.folder.id)}
					aria-label={isExpanded ? 'Unterordner einklappen' : 'Unterordner ausklappen'}
				>
					<svg
						width="12"
						height="12"
						viewBox="0 0 12 12"
						fill="none"
						class="ft-chevron"
						class:ft-chevron--open={isExpanded}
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
				<span class="ft-caret-spacer" aria-hidden="true"></span>
			{/if}

			{#if editingFolderId === node.folder.id}
				<form
					class="ft-inline-form"
					onsubmit={(e) => {
						e.preventDefault();
						onSubmitRename(node.folder.id);
					}}
				>
					<input
						type="text"
						class="ft-inline-input"
						use:autofocus
						value={renameDraft}
						oninput={(e) => onRenameDraftChange(e.currentTarget.value)}
						onkeydown={(e) => {
							if (e.key === 'Escape') onCancelRename();
						}}
						aria-label="Ordner umbenennen"
					/>
					<button type="submit" class="ft-mini-ok" aria-label="Speichern">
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
						class="ft-mini-cancel"
						aria-label="Abbrechen"
						onclick={onCancelRename}
					>
						<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M4.5 4.5l7 7M11.5 4.5l-7 7"
								stroke="currentColor"
								stroke-width="1.6"
								stroke-linecap="round"
							/>
						</svg>
					</button>
				</form>
			{:else}
				<button
					type="button"
					class="ft-select"
					aria-pressed={isSelected}
					onclick={() => onSelect(node.folder.id)}
				>
					<svg class="ft-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M1.75 3.75A1 1 0 0 1 2.75 2.75h3.5l1.5 1.5h5.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-10.5a1 1 0 0 1-1-1v-8.5Z"
							stroke="currentColor"
							stroke-width="1.35"
							stroke-linejoin="round"
						/>
					</svg>
					<span class="ft-name">{node.folder.name}</span>
					<span class="tabular ft-count">{node.totalCount}</span>
				</button>

				<div class="ft-actions">
					<button
						type="button"
						class="ft-act"
						onclick={() => onStartCreateChild(node.folder.id)}
						title="Unterordner anlegen"
						aria-label="Unterordner in {node.folder.name} anlegen"
					>
						<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M8 3.5v9M3.5 8h9"
								stroke="currentColor"
								stroke-width="1.6"
								stroke-linecap="round"
							/>
						</svg>
					</button>
					<button
						type="button"
						class="ft-act"
						onclick={() => onStartRename(node.folder.id, node.folder.name)}
						title="Umbenennen"
						aria-label="{node.folder.name} umbenennen"
					>
						<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M11.2 2.3l2.5 2.5-8.5 8.5-3 .5.5-3 8.5-8.5Z"
								stroke="currentColor"
								stroke-width="1.4"
								stroke-linejoin="round"
							/>
						</svg>
					</button>
					<button
						type="button"
						class="ft-act ft-act--danger"
						onclick={() => onDeleteFolder(node.folder.id, node.folder.name)}
						title="Ordner löschen"
						aria-label="{node.folder.name} löschen"
					>
						<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M3 4.5h10M6 4.5V3a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 .5.5v1.5M4.5 4.5l.6 8.2a1 1 0 0 0 1 .8h3.8a1 1 0 0 0 1-.8l.6-8.2"
								stroke="currentColor"
								stroke-width="1.4"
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
				class="ft-child-create"
				style="padding-left: {24 + node.depth * 14}px;"
				onsubmit={(e) => {
					e.preventDefault();
					onSubmitCreateChild(node.folder.id);
				}}
			>
				<input
					type="text"
					class="ft-inline-input"
					use:autofocus
					value={newChildName}
					oninput={(e) => onNewChildNameChange(e.currentTarget.value)}
					onkeydown={(e) => {
						if (e.key === 'Escape') onCancelCreateChild();
					}}
					placeholder="Unterordner …"
					aria-label="Name des Unterordners"
				/>
				<button type="submit" class="ft-mini-ok" aria-label="Anlegen">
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
					class="ft-mini-cancel"
					aria-label="Abbrechen"
					onclick={onCancelCreateChild}
				>
					<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M4.5 4.5l7 7M11.5 4.5l-7 7"
							stroke="currentColor"
							stroke-width="1.6"
							stroke-linecap="round"
						/>
					</svg>
				</button>
			</form>
		{/if}

		{#if hasChildren && isExpanded}
			<ul class="ft-sublist">
				<FolderTreeBranch
					nodes={node.children}
					{selectedFolderId}
					{expandedIds}
					{dragOverFolderId}
					{editingFolderId}
					{creatingParentId}
					{renameDraft}
					{newChildName}
					{onSelect}
					{onToggleExpand}
					{onStartCreateChild}
					{onSubmitCreateChild}
					{onCancelCreateChild}
					{onStartRename}
					{onSubmitRename}
					{onCancelRename}
					{onDeleteFolder}
					{onDropPost}
					{onDragOverFolder}
					{onDragLeaveFolder}
					{onRenameDraftChange}
					{onNewChildNameChange}
				/>
			</ul>
		{/if}
	</li>
{/each}

<style>
	.ft-node {
		list-style: none;
	}

	.ft-sublist {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.ft-row {
		position: relative;
		display: flex;
		align-items: center;
		gap: 4px;
		min-height: 32px;
		padding-right: 8px;
		border-radius: var(--radius-sm);
		border: 1px solid transparent;
		transition: background-color 130ms var(--ease);
	}

	.ft-row:hover {
		background-color: var(--bg-raised);
	}

	.ft-row--active {
		background-color: var(--bg-page);
		border-color: var(--line-hairline);
	}

	.ft-row--drop {
		background-color: var(--accent-soft);
		border-color: var(--accent);
	}

	.ft-caret {
		flex: none;
		width: 22px;
		height: 24px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--ink-muted);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.ft-caret:hover {
		color: var(--ink-primary);
	}

	.ft-chevron {
		transition: transform 140ms var(--ease);
	}

	.ft-chevron--open {
		transform: rotate(90deg);
	}

	.ft-caret-spacer {
		flex: none;
		width: 22px;
	}

	.ft-select {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 7px;
		border: 0;
		padding: 4px 2px;
		background: transparent;
		text-align: left;
		cursor: pointer;
		color: var(--ink-secondary);
		font-size: 13px;
	}

	.ft-row:hover .ft-select {
		color: var(--ink-primary);
	}

	.ft-row--active .ft-select {
		font-weight: 500;
		color: var(--ink-primary);
	}

	.ft-icon {
		flex: none;
		color: var(--ink-muted);
	}

	.ft-row--active .ft-icon {
		color: var(--accent);
	}

	.ft-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ft-count {
		flex: none;
		font-size: 12px;
		color: var(--ink-muted);
	}

	.ft-actions {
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

	.ft-row--active .ft-actions {
		background-color: var(--bg-page);
	}

	.ft-row:hover .ft-actions,
	.ft-row:focus-within .ft-actions {
		opacity: 1;
		pointer-events: auto;
	}

	.ft-row:hover .ft-count,
	.ft-row:focus-within .ft-count {
		opacity: 0;
	}

	@media (hover: none), (pointer: coarse) {
		.ft-actions {
			position: static;
			transform: none;
			padding-left: 0;
			background: transparent;
			opacity: 1;
			pointer-events: auto;
		}
		.ft-row:hover .ft-count,
		.ft-row:focus-within .ft-count {
			opacity: 1;
		}
	}

	.ft-act {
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

	.ft-act:hover {
		background-color: var(--bg-page);
		color: var(--ink-primary);
	}

	.ft-act--danger:hover {
		color: var(--status-danger);
	}

	.ft-inline-form,
	.ft-child-create {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 3px 4px 3px 0;
	}

	.ft-inline-input {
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

	.ft-mini-ok,
	.ft-mini-cancel {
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

	.ft-mini-ok {
		border-color: var(--accent);
		color: var(--accent);
	}

	.ft-mini-ok:hover {
		background-color: var(--accent-soft);
	}

	.ft-mini-cancel:hover {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.ft-caret:focus-visible,
	.ft-select:focus-visible,
	.ft-act:focus-visible,
	.ft-inline-input:focus-visible,
	.ft-mini-ok:focus-visible,
	.ft-mini-cancel:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}
</style>
