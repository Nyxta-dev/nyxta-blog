<script lang="ts">
	import { onMount } from 'svelte';
	import { copyText } from '#lib/copyCode';

	interface TokenInfo {
		id: string;
		name: string;
		scope: 'comments' | 'content';
		created_at: string;
		expires_at: string;
	}

	let { onClose }: { onClose: () => void } = $props();

	let tokens = $state<TokenInfo[]>([]);
	let newName = $state('');
	let newScope = $state<TokenInfo['scope']>('comments');
	let newToken = $state('');
	let copied = $state(false);
	let busy = $state(false);
	let errorMsg = $state('');

	async function request<T>(url: string, init?: RequestInit): Promise<T | null> {
		busy = true;
		errorMsg = '';
		try {
			const res = await fetch(url, init);
			const data = (await res.json().catch(() => ({}))) as { message?: string };
			if (!res.ok) throw new Error(data.message || 'Anfrage fehlgeschlagen');
			return data as T;
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Anfrage fehlgeschlagen';
			return null;
		} finally {
			busy = false;
		}
	}

	onMount(async () => {
		tokens = (await request<{ tokens: TokenInfo[] }>('/api/tokens'))?.tokens ?? [];
	});

	async function handleCreate() {
		const out = await request<{ token: string; record: TokenInfo }>('/api/tokens', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name: newName, scope: newScope })
		});
		if (!out) return;
		tokens = [...tokens, out.record];
		newToken = out.token;
		copied = false;
		newName = '';
	}

	async function handleRevoke(id: string) {
		const out = await request(`/api/tokens/${id}`, { method: 'DELETE' });
		if (out) tokens = tokens.filter((t) => t.id !== id);
	}

	const formatDate = (iso: string) => new Date(iso).toLocaleDateString('de-DE');
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onClose()} />

<div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onClose()}>
	<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="tokens-modal-title">
		<header class="modal-head">
			<h2 id="tokens-modal-title">Zugriffstokens für den Konnektor</h2>
			<button type="button" class="modal-close" aria-label="Schließen" onclick={onClose}>×</button>
		</header>

		<div class="modal-body">
			<p class="modal-desc">
				Mit einem Token greifen Claude und andere MCP-Clients unter <code>/mcp</code> in deinem Namen
				auf Beiträge zu. Veröffentlichen und löschen können sie damit nichts. Gelesene Entwürfe gehen dabei an den jeweiligen KI-Anbieter.
				Ein Token gilt 90 Tage.
			</p>

			{#if errorMsg}
				<p class="modal-error" role="alert">{errorMsg}</p>
			{/if}

			<form
				class="token-form"
				onsubmit={(e) => {
					e.preventDefault();
					void handleCreate();
				}}
			>
				<div class="row">
					<label class="sr-only" for="new-token-input">Name des neuen Tokens</label>
					<input
						id="new-token-input"
						type="text"
						maxlength="80"
						bind:value={newName}
						placeholder="Name, z. B. Claude Code Laptop"
					/>
				</div>
				<fieldset class="scope-options">
					<legend class="sr-only">Berechtigung</legend>
					<label><input type="radio" bind:group={newScope} value="comments" /> Nur Kommentare</label>
					<label>
						<input type="radio" bind:group={newScope} value="content" /> Kommentare sowie Glossar,
						Verknüpfungen, Themen und Tags
					</label>
				</fieldset>
				<div class="form-actions">
					<button type="submit" class="btn btn--primary btn--sm" disabled={busy || !newName.trim()}>
						Erstellen
					</button>
				</div>
			</form>

			{#if newToken}
				<div class="new-token" role="status">
					<p class="modal-desc">Jetzt kopieren, das Token wird nur dieses eine Mal angezeigt.</p>
					<div class="row">
						<input
							class="mono"
							type="text"
							readonly
							value={newToken}
							aria-label="Neues Token"
							onfocus={(e) => e.currentTarget.select()}
						/>
						<button
							type="button"
							class="mini-btn"
							onclick={async () => (copied = await copyText(newToken))}
						>
							{copied ? 'Kopiert' : 'Kopieren'}
						</button>
					</div>
				</div>
			{/if}

			<ul class="token-list">
				{#each tokens as t (t.id)}
					<li class="token-row">
						<span class="token-name">{t.name}</span>
						<span class="token-date">
							{t.scope === 'content' ? 'Kommentare und Inhalte' : 'Nur Kommentare'}
						</span>
						<span class="token-date">gültig bis {formatDate(t.expires_at)}</span>
						<button
							type="button"
							class="mini-btn mini-btn--danger"
							disabled={busy}
							aria-label="Token {t.name} widerrufen"
							onclick={() => void handleRevoke(t.id)}
						>
							Widerrufen
						</button>
					</li>
				{:else}
					<li class="modal-desc">Noch keine gültigen Tokens.</li>
				{/each}
			</ul>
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

	.row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.row input {
		flex: 1;
		min-width: 0;
		height: 34px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.token-form,
	.scope-options {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.scope-options {
		padding: 0;
		margin: 0;
		border: 0;
		font-size: 13px;
		color: var(--ink-secondary);
	}

	.scope-options input {
		accent-color: var(--accent);
	}

	.form-actions {
		display: flex;
		justify-content: flex-end;
	}

	.btn--sm {
		height: 34px;
		padding: 0 12px;
		font-size: 12.5px;
	}

	.new-token {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: 10px;
		border: 1px solid var(--accent);
		border-radius: var(--radius-sm);
	}

	.token-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.token-row {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
	}

	.token-name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		font-size: 13.5px;
		font-weight: 500;
	}

	.token-date {
		font-size: 12px;
		color: var(--ink-muted);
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

	.mini-btn--danger {
		color: var(--status-danger);
	}
</style>
