<script lang="ts">
	import { onMount } from 'svelte';
	import {
		DRAW_EMBED_MESSAGES,
		type DrawSnapshotResponse,
		type DrawSpace
	} from '#lib/drawTypes';

	let {
		drawPublicUrl,
		drawingId,
		drawingName,
		drawingSpace = 'private',
		confirmLabel = 'In Beitrag übernehmen',
		canUnlink = false,
		onClose,
		onSnapshotSaved,
		onUnlink
	}: {
		drawPublicUrl: string;
		drawingId: string;
		drawingName: string;
		drawingSpace?: DrawSpace;
		confirmLabel?: string;
		canUnlink?: boolean;
		onClose: () => void;
		onSnapshotSaved: (snapshot: DrawSnapshotResponse) => void;
		onUnlink?: () => void;
	} = $props();

	let iframeEl: HTMLIFrameElement | undefined = $state();
	let iframeReady = $state(false);
	let unavailableReason = $state<'not_found' | 'trashed' | null>(null);
	let saving = $state(false);
	let errorMessage = $state('');

	let pendingFlush: {
		requestId: string;
		resolve: (res: { ok: boolean; empty?: boolean; error?: string }) => void;
		timer: ReturnType<typeof setTimeout>;
	} | null = null;

	const drawOrigin = $derived.by(() => {
		try {
			return new URL(drawPublicUrl).origin;
		} catch {
			return '';
		}
	});

	const activeTheme = $derived.by(() => {
		if (typeof document === 'undefined') return 'light';
		return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
	});

	const embedSrc = $derived(
		`${drawPublicUrl.replace(/\/+$/, '')}/embed/draw/${encodeURIComponent(drawingId)}?theme=${activeTheme}`
	);

	const fullTabUrl = $derived(
		`${drawPublicUrl.replace(/\/+$/, '')}/draw/${encodeURIComponent(drawingId)}`
	);

	function requestIframeFlush(): Promise<{ ok: boolean; empty?: boolean; error?: string }> {
		const win = iframeEl?.contentWindow;
		if (!win || !drawOrigin || !iframeReady) {
			// If the user edited in a separate tab or iframe hasn't posted ready,
			// proceed directly to server-side export.
			return Promise.resolve({ ok: true });
		}
		return new Promise((resolve) => {
			const requestId = `flush-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
			const timer = setTimeout(() => {
				if (pendingFlush?.requestId === requestId) {
					pendingFlush = null;
					resolve({ ok: true });
				}
			}, 4000);
			pendingFlush = { requestId, resolve, timer };
			win.postMessage(
				{
					type: DRAW_EMBED_MESSAGES.flush,
					requestId,
					drawingId
				},
				drawOrigin
			);
		});
	}

	async function takeSnapshot() {
		saving = true;
		errorMessage = '';
		try {
			const flush = await requestIframeFlush();
			if (!flush.ok) {
				errorMessage = flush.error || 'Änderungen konnten nicht gespeichert werden.';
				return;
			}
			if (flush.empty) {
				errorMessage =
					'Zeichne mindestens ein Element, bevor du das Drawing übernimmst.';
				return;
			}

			const res = await fetch(`/api/draw/drawings/${encodeURIComponent(drawingId)}/snapshot`, {
				method: 'POST'
			});
			const body = (await res.json().catch(() => ({}))) as DrawSnapshotResponse & {
				error?: string;
				message?: string;
			};
			if (!res.ok) {
				if (res.status === 404) {
					unavailableReason = 'not_found';
				}
				errorMessage = body.message || 'Drawing-Snapshot konnte nicht erstellt werden.';
				return;
			}
			onSnapshotSaved(body);
		} catch {
			errorMessage = 'Verbindung zu Draw fehlgeschlagen.';
		} finally {
			saving = false;
		}
	}

	function handleMessage(event: MessageEvent) {
		if (!drawOrigin || event.origin !== drawOrigin) return;
		const data = event.data as Record<string, unknown> | null;
		if (!data || typeof data !== 'object') return;
		if (data.drawingId !== drawingId) return;

		if (data.type === DRAW_EMBED_MESSAGES.ready) {
			iframeReady = true;
			unavailableReason = null;
			return;
		}
		if (data.type === DRAW_EMBED_MESSAGES.unavailable) {
			iframeReady = false;
			unavailableReason = data.reason === 'trashed' ? 'trashed' : 'not_found';
			errorMessage =
				unavailableReason === 'trashed'
					? 'Das Quell-Drawing liegt im Papierkorb von Draw.'
					: 'Das Quell-Drawing ist in Draw nicht mehr verfügbar.';
			return;
		}
		if (data.type === DRAW_EMBED_MESSAGES.flushed && pendingFlush) {
			if (data.requestId !== pendingFlush.requestId) return;
			const current = pendingFlush;
			pendingFlush = null;
			clearTimeout(current.timer);
			current.resolve({
				ok: Boolean(data.ok),
				empty: Boolean(data.empty),
				error: typeof data.error === 'string' ? data.error : undefined
			});
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && !saving) {
			event.preventDefault();
			onClose();
		}
	}

	onMount(() => {
		window.addEventListener('message', handleMessage);
		return () => {
			window.removeEventListener('message', handleMessage);
			if (pendingFlush) {
				clearTimeout(pendingFlush.timer);
				pendingFlush = null;
			}
		};
	});
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="embed-backdrop" role="presentation">
	<div
		class="embed-dialog"
		role="dialog"
		aria-modal="true"
		aria-labelledby="draw-embed-title"
	>
		<header class="em-head">
			<div class="em-head-left">
				<span class="em-badge mono">DRAW</span>
				<h2 id="draw-embed-title" class="em-title">{drawingName || 'Drawing'}</h2>
				<span class="em-space mono" class:em-space--team={drawingSpace === 'team'}>
					{drawingSpace === 'team' ? 'Team' : 'Private'}
				</span>
			</div>
			<div class="em-head-right">
				<a
					href={fullTabUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="em-link"
				>
					In neuem Tab öffnen
				</a>
				<button type="button" class="btn btn--ghost em-btn" disabled={saving} onclick={onClose}>
					Abbrechen
				</button>
				<button
					type="button"
					class="btn btn--primary em-btn"
					disabled={saving || unavailableReason !== null}
					onclick={() => void takeSnapshot()}
				>
					{saving ? 'Übernimmt …' : confirmLabel}
				</button>
			</div>
		</header>

		{#if errorMessage}
			<div class="em-alert" role="alert">
				<span>{errorMessage}</span>
				<div class="em-alert-actions">
					{#if unavailableReason && canUnlink && onUnlink}
						<button type="button" class="mini-unlink-btn" onclick={onUnlink}>
							Verknüpfung lösen
						</button>
					{/if}
					<button
						type="button"
						class="em-alert-close"
						aria-label="Hinweis schließen"
						onclick={() => (errorMessage = '')}
					>
						×
					</button>
				</div>
			</div>
		{/if}

		<div class="em-frame-wrap">
			<iframe
				bind:this={iframeEl}
				src={embedSrc}
				title="Draw Editor: {drawingName}"
				class="em-iframe"
				allow="clipboard-read; clipboard-write"
			></iframe>
		</div>
	</div>
</div>

<style>
	.embed-backdrop {
		position: fixed;
		inset: 0;
		z-index: 70;
		padding: var(--space-4);
		background-color: rgba(16, 18, 22, 0.52);
		display: flex;
	}

	.embed-dialog {
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		color: var(--ink-primary);
		overflow: hidden;
	}

	.em-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: 10px var(--space-4);
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.em-head-left {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
	}

	.em-badge {
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		background-color: var(--accent-soft);
		color: var(--accent);
		font-size: 10px;
		font-weight: 600;
	}

	.em-title {
		font-size: 14px;
		font-weight: 600;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.em-space {
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 11px;
		color: var(--ink-secondary);
	}

	.em-space--team {
		border-color: var(--accent);
		color: var(--accent);
	}

	.em-head-right {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}

	.em-link {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		padding: 0 var(--space-2);
	}

	.em-link:hover {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.em-btn {
		height: 32px;
		padding: 0 var(--space-3);
		font-size: 12px;
	}

	.em-alert {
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

	.em-alert-actions {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.mini-unlink-btn {
		height: 24px;
		padding: 0 8px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--status-danger);
		background-color: var(--bg-page);
		color: var(--status-danger);
		font-size: 11px;
		font-weight: 500;
		cursor: pointer;
	}

	.em-alert-close {
		border: none;
		background: transparent;
		font-size: 15px;
		color: inherit;
		cursor: pointer;
	}

	.em-frame-wrap {
		flex: 1 1 auto;
		min-height: 0;
		background-color: var(--bg-page);
	}

	.em-iframe {
		display: block;
		width: 100%;
		height: 100%;
		border: none;
	}

	.em-link:focus-visible,
	.em-btn:focus-visible,
	.mini-unlink-btn:focus-visible,
	.em-alert-close:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 720px) {
		.embed-backdrop {
			padding: 0;
		}
		.embed-dialog {
			border-radius: 0;
			border: none;
		}
	}
</style>
