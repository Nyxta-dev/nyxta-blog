<script lang="ts">
	import { onMount } from 'svelte';
	import {
		DRAW_EMBED_MESSAGES,
		type DrawCropRect,
		type DrawSnapshotResponse,
		type DrawSpace
	} from '#lib/drawTypes';

	let {
		drawPublicUrl,
		drawingId,
		drawingName,
		drawingSpace = 'private',
		activeCrop = null,
		confirmLabel = 'In Beitrag übernehmen',
		canUnlink = false,
		onClose,
		onChooseCrop,
		onSnapshotSaved,
		onUnlink
	}: {
		drawPublicUrl: string;
		drawingId: string;
		drawingName: string;
		drawingSpace?: DrawSpace;
		activeCrop?: DrawCropRect | null;
		confirmLabel?: string;
		canUnlink?: boolean;
		onClose: () => void;
		onChooseCrop?: () => void;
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

	async function flushAndChooseCrop() {
		if (!onChooseCrop || saving) return;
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
					'Zeichne mindestens ein Element, bevor du einen Ausschnitt wählst.';
				return;
			}
			onChooseCrop();
		} finally {
			saving = false;
		}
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
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ crop: activeCrop ?? null })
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
		if (iframeEl?.contentWindow && event.source !== iframeEl.contentWindow) return;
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
				<span class="em-icon" aria-hidden="true">
					<svg width="15" height="15" viewBox="0 0 16 16" fill="none">
						<path d="M11.5 2.5l2 2-7.5 7.5-3 .75.75-3L11.5 2.5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
					</svg>
				</span>
				<h2 id="draw-embed-title" class="em-title">{drawingName || 'Drawing'}</h2>
				<span class="em-space" class:em-space--team={drawingSpace === 'team'}>
					{drawingSpace === 'team' ? 'Team' : 'Private'}
				</span>
				{#if activeCrop}
					<span class="em-crop-badge" title="Gespeicherter Ausschnitt bleibt beim Aktualisieren erhalten">
						Ausschnitt aktiv
					</span>
				{/if}
			</div>
			<div class="em-head-right">
				<a
					href={fullTabUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="em-link"
				>
					<span>In Draw öffnen</span>
					<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M9.5 2.5h4v4M13.5 2.5L7.5 8.5M6.5 4h-3a1 1 0 0 0-1 1v7.5a1 1 0 0 0 1 1H11a1 1 0 0 0 1-1v-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
					</svg>
				</a>
				<button type="button" class="em-btn" disabled={saving} onclick={onClose}>
					Abbrechen
				</button>
				{#if onChooseCrop}
					<button
						type="button"
						class="em-btn"
						disabled={saving || unavailableReason !== null}
						onclick={() => void flushAndChooseCrop()}
					>
						{activeCrop ? 'Ausschnitt anpassen' : 'Ausschnitt wählen'}
					</button>
				{/if}
				<button
					type="button"
					class="em-btn em-btn--primary"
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
						<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
						</svg>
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
		padding: 16px;
		background-color: rgba(16, 18, 22, 0.52);
		display: flex;
	}

	.embed-dialog {
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		color: var(--ink-primary);
		box-shadow: var(--shadow-popover);
		overflow: hidden;
	}

	.em-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 52px;
		padding: 10px 16px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.em-head-left {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	.em-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--accent);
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
		padding: 2px 7px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.em-space--team {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.em-crop-badge {
		padding: 2px 7px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--accent);
		background-color: var(--accent-soft);
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
		white-space: nowrap;
	}

	.em-head-right {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.em-link {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 32px;
		padding: 0 8px;
		border-radius: var(--radius-sm);
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.em-link:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.em-btn {
		height: 32px;
		padding: 0 12px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.em-btn:hover:not(:disabled) {
		border-color: var(--line-control);
		background-color: var(--bg-raised);
	}

	.em-btn--primary {
		border-color: var(--accent);
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.em-btn--primary:hover:not(:disabled) {
		border-color: var(--accent-hover);
		background-color: var(--accent-hover);
	}

	.em-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.em-alert {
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

	.em-alert-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.mini-unlink-btn {
		height: 26px;
		padding: 0 10px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--status-danger);
		background-color: var(--bg-page);
		color: var(--status-danger);
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
	}

	.em-alert-close {
		width: 24px;
		height: 24px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 0;
		background: transparent;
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
		border: 0;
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
		}
	}
</style>
