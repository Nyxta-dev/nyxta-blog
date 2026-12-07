<script lang="ts">
	import type { Post, TopicRecord } from '#lib/server/db';

	let {
		topics,
		posts,
		onClose,
		onTopicsUpdated
	}: {
		topics: TopicRecord[];
		posts: Post[];
		onClose: () => void;
		onTopicsUpdated: (nextTopics: TopicRecord[], nextPosts?: Post[]) => void;
	} = $props();

	let newTopicName = $state('');
	let editingId = $state<number | null>(null);
	let editingName = $state('');
	let busy = $state(false);
	let errorMsg = $state('');

	function postCountForTopic(name: string): number {
		const lower = name.toLowerCase();
		return posts.filter((p) => p.topic.toLowerCase() === lower).length;
	}

	async function handleCreate() {
		const name = newTopicName.trim();
		if (!name || busy) return;
		busy = true;
		errorMsg = '';
		try {
			const res = await fetch('/api/topics', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.message || 'Thema konnte nicht angelegt werden');
			newTopicName = '';
			onTopicsUpdated(data.topics);
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Fehler beim Anlegen';
		} finally {
			busy = false;
		}
	}

	async function handleRename(id: number) {
		const name = editingName.trim();
		if (!name || busy) return;
		busy = true;
		errorMsg = '';
		try {
			const res = await fetch(`/api/topics/${id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.message || 'Umbenennen fehlgeschlagen');
			editingId = null;
			editingName = '';
			onTopicsUpdated(data.topics, data.posts);
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Fehler beim Umbenennen';
		} finally {
			busy = false;
		}
	}

	async function handleMove(index: number, delta: -1 | 1) {
		const target = index + delta;
		if (target < 0 || target >= topics.length || busy) return;
		const reordered = [...topics];
		const [item] = reordered.splice(index, 1);
		reordered.splice(target, 0, item);
		busy = true;
		errorMsg = '';
		try {
			const res = await fetch('/api/topics/reorder', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ orderedIds: reordered.map((t) => t.id) })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.message || 'Sortierung fehlgeschlagen');
			onTopicsUpdated(data.topics);
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Fehler beim Sortieren';
		} finally {
			busy = false;
		}
	}

	async function handleDelete(id: number) {
		if (busy) return;
		busy = true;
		errorMsg = '';
		try {
			const res = await fetch(`/api/topics/${id}`, { method: 'DELETE' });
			const data = await res.json();
			if (!res.ok) throw new Error(data.message || 'Löschen fehlgeschlagen');
			onTopicsUpdated(data.topics);
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Fehler beim Löschen';
		} finally {
			busy = false;
		}
	}
</script>

<div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onClose()}>
	<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="topics-modal-title">
		<header class="modal-head">
			<h2 id="topics-modal-title">Themen verwalten</h2>
			<button type="button" class="modal-close" aria-label="Schließen" onclick={onClose}>×</button>
		</header>

		<div class="modal-body">
			<p class="modal-desc">
				Themen gelten für Filter, Git-Sync-Validierung und die Redaktion. Beim Umbenennen werden alle
				zugeordneten Inhalte automatisch mit aktualisiert.
			</p>

			{#if errorMsg}
				<p class="modal-error" role="alert">{errorMsg}</p>
			{/if}

			<form
				class="add-row"
				onsubmit={(e) => {
					e.preventDefault();
					void handleCreate();
				}}
			>
				<label class="sr-only" for="new-topic-input">Neues Thema</label>
				<input
					id="new-topic-input"
					type="text"
					bind:value={newTopicName}
					placeholder="Neues Thema (z. B. Cloud Security)"
					disabled={busy}
				/>
				<button type="submit" class="btn btn--primary btn--sm" disabled={busy || !newTopicName.trim()}>
					Anlegen
				</button>
			</form>

			<ol class="topic-manage-list">
				{#each topics as t, idx (t.id)}
					{@const count = postCountForTopic(t.name)}
					<li class="topic-manage-row">
						{#if editingId === t.id}
							<form
								class="rename-form"
								onsubmit={(e) => {
									e.preventDefault();
									void handleRename(t.id);
								}}
							>
								<input type="text" bind:value={editingName} aria-label="Neuer Themenname" />
								<button type="submit" class="mini-btn mini-btn--accent" disabled={busy}>
									Speichern
								</button>
								<button
									type="button"
									class="mini-btn"
									onclick={() => {
										editingId = null;
										editingName = '';
									}}
								>
									Abbrechen
								</button>
							</form>
						{:else}
							<div class="topic-info">
								<span class="topic-name">{t.name}</span>
								<span class="mono topic-count">{count} {count === 1 ? 'Inhalt' : 'Inhalte'}</span>
							</div>
							<div class="topic-btns">
								<button
									type="button"
									class="mini-btn"
									disabled={busy || idx === 0}
									aria-label="{t.name} nach oben"
									onclick={() => handleMove(idx, -1)}
								>
									↑
								</button>
								<button
									type="button"
									class="mini-btn"
									disabled={busy || idx === topics.length - 1}
									aria-label="{t.name} nach unten"
									onclick={() => handleMove(idx, 1)}
								>
									↓
								</button>
								<button
									type="button"
									class="mini-btn"
									disabled={busy}
									onclick={() => {
										editingId = t.id;
										editingName = t.name;
									}}
								>
									Umbenennen
								</button>
								<button
									type="button"
									class="mini-btn mini-btn--danger"
									disabled={busy || count > 0}
									title={count > 0 ? 'Wird noch von Inhalten verwendet' : 'Thema löschen'}
									onclick={() => handleDelete(t.id)}
								>
									Löschen
								</button>
							</div>
						{/if}
					</li>
				{/each}
			</ol>
		</div>
	</div>
</div>

<style>
	.modal-backdrop {
		position: fixed;
		inset: 0;
		background-color: rgba(16, 18, 22, 0.48);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-4);
		z-index: 60;
	}

	.modal-card {
		width: 100%;
		max-width: 560px;
		max-height: 85vh;
		display: flex;
		flex-direction: column;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		overflow: hidden;
	}

	.modal-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 18px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.modal-head h2 {
		font-size: 15px;
		font-weight: 600;
	}

	.modal-close {
		width: 28px;
		height: 28px;
		border: 0;
		background: transparent;
		font-size: 20px;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.modal-body {
		padding: 16px 18px;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.modal-desc {
		font-size: 13px;
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.modal-error {
		padding: 8px 10px;
		border: 1px solid var(--status-danger);
		border-radius: var(--radius-sm);
		font-size: 12.5px;
		color: var(--status-danger);
	}

	.add-row {
		display: flex;
		gap: var(--space-2);
	}

	.add-row input {
		flex: 1;
		height: 34px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.btn--sm {
		height: 34px;
		padding: 0 12px;
		font-size: 12.5px;
	}

	.topic-manage-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.topic-manage-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 10px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
	}

	.topic-info {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}

	.topic-name {
		font-size: 13.5px;
		font-weight: 500;
		color: var(--ink-primary);
	}

	.topic-count {
		font-size: 11.5px;
		color: var(--ink-muted);
	}

	.topic-btns,
	.rename-form {
		display: flex;
		align-items: center;
		gap: 4px;
	}

	.rename-form {
		width: 100%;
	}

	.rename-form input {
		flex: 1;
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.mini-btn {
		height: 26px;
		padding: 0 8px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12px;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.mini-btn:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.mini-btn--accent {
		border-color: var(--accent);
		color: var(--accent);
	}

	.mini-btn--danger {
		color: var(--status-danger);
	}
</style>
