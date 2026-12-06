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
			style="padding-left: {8 + node.depth * 14}px;"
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
					<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
						{#if isExpanded}
							<path d="M2 3.5L5 6.8L8 3.5" fill="none" stroke="currentColor" stroke-width="1.4" />
						{:else}
							<path d="M3.5 2L6.8 5L3.5 8" fill="none" stroke="currentColor" stroke-width="1.4" />
						{/if}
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
					<button type="submit" class="ft-mini-ok">OK</button>
				</form>
			{:else}
				<button
					type="button"
					class="ft-select"
					aria-pressed={isSelected}
					onclick={() => onSelect(node.folder.id)}
				>
					<svg class="ft-icon" width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
						<path
							d="M1.5 3.5h4.3l1.4 1.5h7.3v8h-13v-9.5Z"
							fill="none"
							stroke="currentColor"
							stroke-width="1.3"
							stroke-linejoin="round"
						/>
					</svg>
					<span class="ft-name">{node.folder.name}</span>
					<span class="mono ft-count">{node.totalCount}</span>
				</button>

				<div class="ft-actions">
					<button
						type="button"
						class="ft-act"
						onclick={() => onStartCreateChild(node.folder.id)}
						title="Unterordner anlegen"
						aria-label="Unterordner in {node.folder.name} anlegen"
					>
						+
					</button>
					<button
						type="button"
						class="ft-act"
						onclick={() => onStartRename(node.folder.id, node.folder.name)}
						title="Umbenennen"
						aria-label="{node.folder.name} umbenennen"
					>
						<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true">
							<path d="M11.2 2.3 13.7 4.8 5.2 13.3 2.2 13.8 2.7 10.8Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
						</svg>
					</button>
					<button
						type="button"
						class="ft-act ft-act--danger"
						onclick={() => onDeleteFolder(node.folder.id, node.folder.name)}
						title="Ordner löschen"
						aria-label="{node.folder.name} löschen"
					>
						×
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
				<button type="submit" class="ft-mini-ok">OK</button>
				<button
					type="button"
					class="ft-mini-cancel"
					aria-label="Abbrechen"
					onclick={onCancelCreateChild}
				>
					×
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
		display: flex;
		align-items: center;
		gap: 4px;
		min-height: 29px;
		padding-right: 6px;
		border-radius: var(--radius-xs);
		border: 1px solid transparent;
		transition: background-color 110ms var(--ease);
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
		width: 24px;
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

	.ft-caret-spacer {
		flex: none;
		width: 24px;
	}

	.ft-select {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 6px;
		border: 0;
		padding: 4px 2px;
		background: transparent;
		text-align: left;
		cursor: pointer;
		color: var(--ink-primary);
		font-size: 12.5px;
	}

	.ft-row--active .ft-select {
		font-weight: 500;
		color: var(--accent);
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
		font-size: 11px;
		color: var(--ink-muted);
	}

	.ft-actions {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 2px;
		opacity: 0;
		transition: opacity 110ms var(--ease);
	}

	.ft-row:hover .ft-actions,
	.ft-row:focus-within .ft-actions,
	.ft-row--active .ft-actions {
		opacity: 1;
	}

	@media (hover: none), (pointer: coarse) {
		.ft-actions {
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
		font-size: 13px;
		line-height: 1;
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
		height: 24px;
		padding: 0 6px;
		border: 1px solid var(--accent);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12px;
	}

	.ft-mini-ok,
	.ft-mini-cancel {
		flex: none;
		height: 24px;
		padding: 0 6px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 11px;
		cursor: pointer;
	}

	.ft-mini-ok {
		border-color: var(--accent);
		color: var(--accent);
		font-weight: 500;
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
