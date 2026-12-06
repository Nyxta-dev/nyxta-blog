<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type {
		DrawCropRect,
		DrawFrameSummary,
		DrawSnapshotResponse,
		DrawSpace
	} from '#lib/drawTypes';
	import {
		fitCropToAspect,
		fullLocalCrop,
		isFullLocalCrop,
		localCropToSceneRect,
		parseSvgViewBoxDimensions,
		sceneRectToLocalCrop,
		updateCropForDrag,
		type AspectPreset,
		type CropHandle,
		type LocalCropRect,
		type SceneBox
	} from '#lib/drawCrop';

	let {
		drawingId,
		drawingName,
		drawingSpace = 'private',
		initialCrop = null,
		isCover = false,
		isReplace = false,
		onClose,
		onBack,
		onEditInDraw,
		onSnapshotSaved
	}: {
		drawingId: string;
		drawingName: string;
		drawingSpace?: DrawSpace;
		initialCrop?: DrawCropRect | null;
		isCover?: boolean;
		isReplace?: boolean;
		onClose: () => void;
		onBack?: () => void;
		onEditInDraw?: () => void;
		onSnapshotSaved: (snapshot: DrawSnapshotResponse) => void;
	} = $props();

	let loading = $state(true);
	let emptyDrawing = $state(false);
	let loadError = $state('');
	let submitError = $state('');
	let infoNotice = $state('');
	let saving = $state(false);

	let previewObjectUrl = $state<string | null>(null);
	let sceneBox = $state<SceneBox | null>(null);
	let frames = $state<DrawFrameSummary[]>([]);
	let localCrop = $state<LocalCropRect>({ x: 0, y: 0, width: 100, height: 100 });
	let aspect = $state<AspectPreset>('free');
	let activeFrameId = $state<string | null>(null);

	// Stage measurement for exact aspect-matched surface sizing
	let stageEl: HTMLDivElement | undefined = $state();
	let surfaceEl: HTMLDivElement | undefined = $state();
	let stageSize = $state({ width: 720, height: 460 });

	// Pointer drag state
	let dragging = $state(false);
	let dragSession: {
		pointerId: number;
		handle: CropHandle;
		startClientX: number;
		startClientY: number;
		startCrop: LocalCropRect;
		drawAnchor?: { x: number; y: number };
		scaleX: number;
		scaleY: number;
		moved: boolean;
	} | null = null;

	const isFull = $derived(sceneBox ? isFullLocalCrop(localCrop, sceneBox) : true);

	const surfaceDims = $derived.by(() => {
		if (!sceneBox || sceneBox.width <= 0 || sceneBox.height <= 0) {
			return { width: 0, height: 0 };
		}
		const pad = 32;
		const availW = Math.max(120, stageSize.width - pad * 2);
		const availH = Math.max(120, stageSize.height - pad * 2);
		const scale = Math.min(availW / sceneBox.width, availH / sceneBox.height);
		return {
			width: Math.max(1, Math.floor(sceneBox.width * scale)),
			height: Math.max(1, Math.floor(sceneBox.height * scale))
		};
	});

	const cropPercentStyle = $derived.by(() => {
		if (!sceneBox || sceneBox.width <= 0 || sceneBox.height <= 0) {
			return 'left: 0%; top: 0%; width: 100%; height: 100%;';
		}
		const left = (localCrop.x / sceneBox.width) * 100;
		const top = (localCrop.y / sceneBox.height) * 100;
		const width = (localCrop.width / sceneBox.width) * 100;
		const height = (localCrop.height / sceneBox.height) * 100;
		return `left: ${left}%; top: ${top}%; width: ${width}%; height: ${height}%;`;
	});

	const confirmLabel = $derived.by(() => {
		if (saving) return 'Exportiert …';
		if (isCover) {
			return isFull ? 'Als Titelbild übernehmen' : 'Ausschnitt als Titelbild';
		}
		if (isReplace) {
			return isFull ? 'Ganzes Drawing übernehmen' : 'Ausschnitt aktualisieren';
		}
		return isFull ? 'Ganzes Drawing übernehmen' : 'Ausschnitt übernehmen';
	});

	const ASPECT_OPTIONS: { id: AspectPreset; label: string }[] = [
		{ id: 'free', label: 'Frei' },
		{ id: '16:9', label: '16:9' },
		{ id: '4:3', label: '4:3' },
		{ id: '1:1', label: '1:1' }
	];

	const RESIZE_HANDLES: { id: Exclude<CropHandle, 'move' | 'draw'>; label: string }[] = [
		{ id: 'nw', label: 'Ecke oben links anpassen' },
		{ id: 'n', label: 'Oberkante anpassen' },
		{ id: 'ne', label: 'Ecke oben rechts anpassen' },
		{ id: 'e', label: 'Rechte Kante anpassen' },
		{ id: 'se', label: 'Ecke unten rechts anpassen' },
		{ id: 's', label: 'Unterkante anpassen' },
		{ id: 'sw', label: 'Ecke unten links anpassen' },
		{ id: 'w', label: 'Linke Kante anpassen' }
	];

	function parseHeaderNum(headers: Headers, name: string): number | null {
		const raw = headers.get(name);
		if (!raw) return null;
		const n = Number(raw);
		return Number.isFinite(n) ? n : null;
	}

	function parseFramesHeader(raw: string | null): DrawFrameSummary[] {
		if (!raw) return [];
		try {
			const parsed = JSON.parse(decodeURIComponent(raw)) as unknown;
			if (!Array.isArray(parsed)) return [];
			return parsed.filter(
				(item): item is DrawFrameSummary =>
					Boolean(item) &&
					typeof item === 'object' &&
					typeof (item as DrawFrameSummary).id === 'string' &&
					typeof (item as DrawFrameSummary).name === 'string' &&
					Number.isFinite(Number((item as DrawFrameSummary).x)) &&
					Number.isFinite(Number((item as DrawFrameSummary).y)) &&
					Number((item as DrawFrameSummary).width) > 0 &&
					Number((item as DrawFrameSummary).height) > 0
			);
		} catch {
			return [];
		}
	}

	function revokePreviewUrl() {
		if (previewObjectUrl) {
			URL.revokeObjectURL(previewObjectUrl);
			previewObjectUrl = null;
		}
	}

	async function loadPreview() {
		loading = true;
		emptyDrawing = false;
		loadError = '';
		submitError = '';
		infoNotice = '';
		revokePreviewUrl();

		try {
			const res = await fetch(`/api/draw/drawings/${encodeURIComponent(drawingId)}/preview`);
			if (res.status === 204) {
				emptyDrawing = true;
				return;
			}
			if (!res.ok) {
				const errJson = (await res.json().catch(() => null)) as { message?: string } | null;
				loadError = errJson?.message || 'Vorschau konnte nicht geladen werden.';
				return;
			}

			const svgText = await res.text();
			const fallbackDims = parseSvgViewBoxDimensions(svgText);
			const sceneW =
				parseHeaderNum(res.headers, 'x-drawing-scene-width') ??
				parseHeaderNum(res.headers, 'x-drawing-width') ??
				fallbackDims?.width ??
				800;
			const sceneH =
				parseHeaderNum(res.headers, 'x-drawing-scene-height') ??
				parseHeaderNum(res.headers, 'x-drawing-height') ??
				fallbackDims?.height ??
				500;
			const originX = parseHeaderNum(res.headers, 'x-drawing-origin-x') ?? 0;
			const originY = parseHeaderNum(res.headers, 'x-drawing-origin-y') ?? 0;
			const nextScene: SceneBox = {
				originX,
				originY,
				width: Math.max(1, sceneW),
				height: Math.max(1, sceneH)
			};

			const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
			previewObjectUrl = URL.createObjectURL(blob);
			sceneBox = nextScene;
			frames = parseFramesHeader(res.headers.get('x-drawing-frames'));

			if (initialCrop) {
				const mapped = sceneRectToLocalCrop(initialCrop, nextScene);
				localCrop = mapped.crop;
				if (mapped.outOfBounds) {
					infoNotice =
						'Der bisherige Ausschnitt lag außerhalb des aktuellen Drawings und wurde zurückgesetzt.';
				}
			} else {
				localCrop = fullLocalCrop(nextScene);
			}
		} catch {
			loadError = 'Verbindung zu Draw fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	function selectAspect(next: AspectPreset) {
		aspect = next;
		activeFrameId = null;
		submitError = '';
		if (sceneBox && next !== 'free') {
			localCrop = fitCropToAspect(localCrop, sceneBox, next);
		}
	}

	function resetFull() {
		if (!sceneBox) return;
		aspect = 'free';
		activeFrameId = null;
		submitError = '';
		localCrop = fullLocalCrop(sceneBox);
	}

	function applyFramePreset(frame: DrawFrameSummary) {
		if (!sceneBox) return;
		aspect = 'free';
		activeFrameId = frame.id;
		submitError = '';
		const mapped = sceneRectToLocalCrop(
			{ x: frame.x, y: frame.y, width: frame.width, height: frame.height },
			sceneBox
		);
		localCrop = mapped.crop;
	}

	function startDrag(event: PointerEvent, handle: CropHandle) {
		if (!sceneBox || !surfaceEl || saving) return;
		if (event.button !== 0) return;

		const rect = surfaceEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;

		event.preventDefault();
		event.stopPropagation();

		const scaleX = sceneBox.width / rect.width;
		const scaleY = sceneBox.height / rect.height;
		const effectiveHandle: CropHandle =
			handle === 'move' && isFull ? 'draw' : handle;

		const drawAnchor =
			effectiveHandle === 'draw'
				? {
						x: (event.clientX - rect.left) * scaleX,
						y: (event.clientY - rect.top) * scaleY
					}
				: undefined;

		dragSession = {
			pointerId: event.pointerId,
			handle: effectiveHandle,
			startClientX: event.clientX,
			startClientY: event.clientY,
			startCrop: { ...localCrop },
			drawAnchor,
			scaleX,
			scaleY,
			moved: false
		};
		dragging = true;
		submitError = '';

		const target = event.currentTarget as HTMLElement | null;
		try {
			target?.setPointerCapture(event.pointerId);
		} catch {}
	}

	function handlePointerMove(event: PointerEvent) {
		if (!dragSession || !sceneBox || event.pointerId !== dragSession.pointerId) return;
		const rawDxPx = event.clientX - dragSession.startClientX;
		const rawDyPx = event.clientY - dragSession.startClientY;

		if (dragSession.handle === 'draw' && !dragSession.moved) {
			if (Math.hypot(rawDxPx, rawDyPx) < 6) return;
		}
		dragSession.moved = true;
		activeFrameId = null;

		const dx = rawDxPx * dragSession.scaleX;
		const dy = rawDyPx * dragSession.scaleY;
		localCrop = updateCropForDrag(
			dragSession.startCrop,
			sceneBox,
			dragSession.handle,
			dx,
			dy,
			aspect,
			dragSession.drawAnchor
		);
	}

	function handlePointerEnd(event: PointerEvent) {
		if (!dragSession || event.pointerId !== dragSession.pointerId) return;
		dragSession = null;
		dragging = false;
	}

	function handleCropKeydown(event: KeyboardEvent) {
		if (!sceneBox || saving) return;
		const step = event.shiftKey ? 2 : 16;
		const resize = event.altKey;

		if (event.key === '0') {
			event.preventDefault();
			resetFull();
			return;
		}
		if (event.key === 'Enter') {
			event.preventDefault();
			void submitSnapshot();
			return;
		}

		let dx = 0;
		let dy = 0;
		if (event.key === 'ArrowLeft') dx = -step;
		else if (event.key === 'ArrowRight') dx = step;
		else if (event.key === 'ArrowUp') dy = -step;
		else if (event.key === 'ArrowDown') dy = step;
		else return;

		event.preventDefault();
		activeFrameId = null;
		submitError = '';
		if (resize) {
			const handle: CropHandle = dx !== 0 ? 'e' : 's';
			localCrop = updateCropForDrag(localCrop, sceneBox, handle, dx, dy, aspect);
		} else {
			localCrop = updateCropForDrag(localCrop, sceneBox, 'move', dx, dy, aspect);
		}
	}

	async function submitSnapshot() {
		if (!sceneBox || saving) return;
		saving = true;
		submitError = '';
		try {
			const crop = localCropToSceneRect(localCrop, sceneBox);
			const res = await fetch(
				`/api/draw/drawings/${encodeURIComponent(drawingId)}/snapshot`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ crop })
				}
			);
			const body = (await res.json().catch(() => ({}))) as DrawSnapshotResponse & {
				error?: string;
				message?: string;
			};
			if (!res.ok) {
				submitError =
					body.message || 'Drawing-Snapshot konnte nicht erstellt werden.';
				return;
			}
			onSnapshotSaved(body);
		} catch {
			submitError = 'Verbindung zu Draw fehlgeschlagen.';
		} finally {
			saving = false;
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && !saving) {
			event.preventDefault();
			onClose();
		}
	}

	let resizeObserver: ResizeObserver | null = null;

	$effect(() => {
		const el = stageEl;
		if (!el) return;
		const measure = () => {
			stageSize = { width: el.clientWidth, height: el.clientHeight };
		};
		measure();
		resizeObserver?.disconnect();
		if (typeof ResizeObserver !== 'undefined') {
			resizeObserver = new ResizeObserver(measure);
			resizeObserver.observe(el);
		}
		return () => {
			resizeObserver?.disconnect();
			resizeObserver = null;
		};
	});

	onMount(() => {
		void loadPreview();
	});

	onDestroy(() => {
		resizeObserver?.disconnect();
		revokePreviewUrl();
	});
</script>

<svelte:window
	onkeydown={handleWindowKeydown}
	onpointermove={handlePointerMove}
	onpointerup={handlePointerEnd}
	onpointercancel={handlePointerEnd}
/>

<div class="dc-backdrop" role="presentation" onclick={() => !saving && onClose()}>
	<div
		class="dc-dialog"
		role="dialog"
		aria-modal="true"
		aria-labelledby="draw-crop-title"
		tabindex="-1"
		onclick={(e) => e.stopPropagation()}
		onkeydown={(e) => e.stopPropagation()}
	>
		<header class="dc-head">
			<div class="dc-head-left">
				{#if onBack}
					<button
						type="button"
						class="dc-back-btn"
						disabled={saving}
						onclick={onBack}
						aria-label="Zurück zur Drawing-Auswahl"
					>
						<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M10 3.5L5.5 8l4.5 4.5"
								stroke="currentColor"
								stroke-width="1.6"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
						<span>Zurück</span>
					</button>
				{/if}
				<span class="dc-head-icon" aria-hidden="true">
					<svg width="15" height="15" viewBox="0 0 16 16" fill="none">
						<path
							d="M4.5 1.75v9.75h9.75M1.75 4.5H11.5v9.75"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</span>
				<h2 id="draw-crop-title" class="dc-title" title={drawingName}>
					{drawingName || 'Drawing'}
				</h2>
				<span class="dc-space" class:dc-space--team={drawingSpace === 'team'}>
					{drawingSpace === 'team' ? 'Team' : 'Private'}
				</span>
			</div>

			<div class="dc-head-right">
				{#if onEditInDraw}
					<button
						type="button"
						class="dc-btn"
						disabled={saving}
						onclick={onEditInDraw}
					>
						In Draw bearbeiten
					</button>
				{/if}
				<button type="button" class="dc-btn" disabled={saving} onclick={onClose}>
					Abbrechen
				</button>
				<button
					type="button"
					class="dc-btn dc-btn--primary"
					disabled={saving || loading || emptyDrawing || Boolean(loadError)}
					onclick={() => void submitSnapshot()}
				>
					{confirmLabel}
				</button>
			</div>
		</header>

		{#if !loading && !emptyDrawing && !loadError && sceneBox}
			<div class="dc-toolbar">
				<div class="dc-toolbar-left">
					<button
						type="button"
						class="dc-chip"
						class:dc-chip--active={isFull && aspect === 'free'}
						onclick={resetFull}
					>
						Ganzes Drawing
					</button>

					<span class="dc-sep" aria-hidden="true"></span>

					<div class="dc-seg" role="group" aria-label="Seitenverhältnis">
						{#each ASPECT_OPTIONS as opt (opt.id)}
							<button
								type="button"
								class="dc-seg-btn"
								class:dc-seg-btn--active={aspect === opt.id}
								aria-pressed={aspect === opt.id}
								onclick={() => selectAspect(opt.id)}
							>
								{opt.label}
							</button>
						{/each}
					</div>

					{#if frames.length > 0}
						<span class="dc-sep" aria-hidden="true"></span>
						{#if frames.length <= 3}
							<div class="dc-frames" role="group" aria-label="Excalidraw-Frames">
								{#each frames as frame (frame.id)}
									<button
										type="button"
										class="dc-chip"
										class:dc-chip--active={activeFrameId === frame.id}
										onclick={() => applyFramePreset(frame)}
										title="Ausschnitt auf Frame „{frame.name}“ setzen"
									>
										<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<rect
												x="2"
												y="3"
												width="12"
												height="10"
												rx="1.5"
												stroke="currentColor"
												stroke-width="1.4"
											/>
										</svg>
										<span class="dc-frame-name">{frame.name}</span>
									</button>
								{/each}
							</div>
						{:else}
							<label class="dc-frame-select-wrap">
								<span class="sr-only">Frame als Ausschnitt wählen</span>
								<select
									class="dc-frame-select"
									value={activeFrameId ?? ''}
									onchange={(e) => {
										const id = e.currentTarget.value;
										const found = frames.find((f) => f.id === id);
										if (found) applyFramePreset(found);
									}}
								>
									<option value="">Frame wählen …</option>
									{#each frames as frame (frame.id)}
										<option value={frame.id}>{frame.name}</option>
									{/each}
								</select>
							</label>
						{/if}
					{/if}
				</div>

				<div class="dc-toolbar-right tabular">
					<span class="dc-dims">
						{Math.round(localCrop.width)} × {Math.round(localCrop.height)} px
					</span>
					<span class="dc-mode-pill" class:dc-mode-pill--cropped={!isFull}>
						{isFull ? 'Vollbild' : 'Ausschnitt'}
					</span>
				</div>
			</div>
		{/if}

		{#if submitError}
			<div class="dc-banner dc-banner--err" role="alert">
				<span>{submitError}</span>
				<button
					type="button"
					class="dc-banner-close"
					aria-label="Hinweis schließen"
					onclick={() => (submitError = '')}
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
					</svg>
				</button>
			</div>
		{:else if infoNotice}
			<div class="dc-banner dc-banner--info" role="status">
				<span>{infoNotice}</span>
				<button
					type="button"
					class="dc-banner-close"
					aria-label="Hinweis schließen"
					onclick={() => (infoNotice = '')}
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
					</svg>
				</button>
			</div>
		{/if}

		<div class="dc-stage" bind:this={stageEl}>
			{#if loading}
				<div class="dc-state" aria-label="Vorschau wird geladen">
					<div class="dc-skel"></div>
					<span>Vorschau wird geladen …</span>
				</div>
			{:else if emptyDrawing}
				<div class="dc-state">
					<p>Dieses Drawing ist noch leer.</p>
					<div class="dc-state-actions">
						{#if onEditInDraw}
							<button type="button" class="dc-btn dc-btn--primary" onclick={onEditInDraw}>
								In Draw zeichnen
							</button>
						{/if}
						<button type="button" class="dc-btn" onclick={onClose}>Schließen</button>
					</div>
				</div>
			{:else if loadError}
				<div class="dc-state" role="alert">
					<p class="dc-err-text">{loadError}</p>
					<div class="dc-state-actions">
						<button type="button" class="dc-btn" onclick={() => void loadPreview()}>
							Erneut versuchen
						</button>
						<button type="button" class="dc-btn" onclick={onClose}>Schließen</button>
					</div>
				</div>
			{:else if previewObjectUrl && sceneBox}
				<div
					bind:this={surfaceEl}
					class="dc-surface"
					class:dc-surface--dragging={dragging}
					style="width: {surfaceDims.width}px; height: {surfaceDims.height}px;"
					role="presentation"
					onpointerdown={(e) => startDrag(e, 'draw')}
					ondblclick={resetFull}
				>
					<img
						src={previewObjectUrl}
						alt={drawingName}
						class="dc-img"
						draggable="false"
					/>

					<!-- Clipped dim scrim around the active crop rectangle -->
					<div class="dc-scrim-clip" aria-hidden="true">
						<div
							class="dc-scrim-hole"
							class:dc-scrim-hole--active={!isFull}
							style={cropPercentStyle}
						></div>
					</div>

					<!-- Interactive crop frame + 8 resize handles (unclipped so edge handles stay fully visible) -->
					<div
						class="dc-crop"
						class:dc-crop--full={isFull}
						class:dc-crop--dragging={dragging}
						style={cropPercentStyle}
						role="slider"
						aria-roledescription="Zuschneiderahmen"
						tabindex="0"
						aria-label="Bildausschnitt anpassen. Pfeiltasten zum Verschieben, Alt plus Pfeiltasten zum Vergrößern oder Verkleinern, 0 für ganzes Drawing."
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={Math.round((localCrop.width / sceneBox.width) * 100)}
						aria-valuetext="{Math.round(localCrop.width)} mal {Math.round(localCrop.height)} Pixel"
						onpointerdown={(e) => startDrag(e, 'move')}
						onkeydown={handleCropKeydown}
					>
						<div class="dc-grid" aria-hidden="true">
							<span class="dc-grid-line dc-grid-line--v1"></span>
							<span class="dc-grid-line dc-grid-line--v2"></span>
							<span class="dc-grid-line dc-grid-line--h1"></span>
							<span class="dc-grid-line dc-grid-line--h2"></span>
						</div>

						{#each RESIZE_HANDLES as handle (handle.id)}
							<button
								type="button"
								class="dc-handle dc-handle--{handle.id}"
								aria-label={handle.label}
								tabindex="-1"
								onpointerdown={(e) => startDrag(e, handle.id)}
								ondblclick={(e) => e.stopPropagation()}
							></button>
						{/each}
					</div>
				</div>
			{/if}
		</div>

		{#if !loading && !emptyDrawing && !loadError}
			<footer class="dc-foot">
				<span>
					{#if isFull}
						Ziehe einen Rahmen über den gewünschten Bereich oder passe die Ecken an.
					{:else}
						Ausschnitt verschieben, an Ecken anpassen oder außen neu aufziehen · Doppelklick setzt zurück
					{/if}
				</span>
			</footer>
		{/if}
	</div>
</div>

<style>
	.dc-backdrop {
		position: fixed;
		inset: 0;
		z-index: 75;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
		background-color: rgba(16, 18, 22, 0.52);
	}

	.dc-dialog {
		width: min(1040px, 100%);
		height: min(820px, calc(100dvh - 32px));
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		color: var(--ink-primary);
		box-shadow: var(--shadow-popover);
		overflow: hidden;
	}

	.dc-head {
		flex: none;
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

	.dc-head-left {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	.dc-back-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		height: 28px;
		padding: 0 8px 0 6px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.dc-back-btn:hover:not(:disabled) {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.dc-head-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--accent);
	}

	.dc-title {
		font-size: 14px;
		font-weight: 600;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 300px;
	}

	.dc-space {
		flex: none;
		padding: 2px 7px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.dc-space--team {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.dc-head-right {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.dc-btn {
		height: 32px;
		padding: 0 12px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
		transition:
			background-color 140ms var(--ease),
			border-color 140ms var(--ease);
	}

	.dc-btn:hover:not(:disabled) {
		border-color: var(--line-control);
		background-color: var(--bg-raised);
	}

	.dc-btn--primary {
		border-color: var(--accent);
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.dc-btn--primary:hover:not(:disabled) {
		border-color: var(--accent-hover);
		background-color: var(--accent-hover);
	}

	.dc-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.dc-toolbar {
		flex: none;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 10px 16px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	.dc-toolbar-left {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.dc-sep {
		width: 1px;
		height: 18px;
		background-color: var(--line-hairline);
	}

	.dc-seg {
		display: inline-flex;
		padding: 2px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.dc-seg-btn {
		height: 26px;
		padding: 0 10px;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.dc-seg-btn:hover {
		color: var(--ink-primary);
	}

	.dc-seg-btn--active {
		background-color: var(--bg-page);
		color: var(--accent);
		font-weight: 600;
	}

	.dc-frames {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.dc-chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 30px;
		padding: 0 10px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.dc-chip:hover {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.dc-chip--active {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.dc-frame-name {
		max-width: 120px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.dc-frame-select-wrap {
		display: inline-flex;
		align-items: center;
	}

	.dc-frame-select {
		height: 30px;
		max-width: 180px;
		padding: 0 8px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-control);
		background-color: var(--bg-page);
		font-size: 12.5px;
		color: var(--ink-primary);
	}

	.dc-toolbar-right {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		color: var(--ink-muted);
	}

	.dc-dims {
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.dc-mode-pill {
		padding: 2px 7px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--ink-muted);
	}

	.dc-mode-pill--cropped {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.dc-banner {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 8px 16px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12.5px;
	}

	.dc-banner--err {
		color: var(--status-danger);
	}

	.dc-banner--info {
		color: var(--ink-secondary);
	}

	.dc-banner-close {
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

	.dc-stage {
		flex: 1 1 auto;
		min-height: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 32px;
		background-color: var(--bg-subtle);
		overflow: hidden;
		user-select: none;
	}

	.dc-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
		font-size: 13px;
		color: var(--ink-muted);
		text-align: center;
	}

	.dc-err-text {
		color: var(--status-danger);
	}

	.dc-state-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.dc-skel {
		width: 220px;
		height: 130px;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-raised);
		animation: dc-pulse 1.4s ease-in-out infinite;
	}

	@keyframes dc-pulse {
		0%,
		100% {
			opacity: 0.55;
		}
		50% {
			opacity: 1;
		}
	}

	.dc-surface {
		position: relative;
		flex: none;
		background-color: var(--bg-page);
		border: 1px solid var(--line-hairline);
		border-radius: 2px;
		cursor: crosshair;
		touch-action: none;
	}

	.dc-img {
		display: block;
		width: 100%;
		height: 100%;
		pointer-events: none;
		user-select: none;
	}

	:global(:root[data-theme='dark']) .dc-img {
		filter: invert(93%) hue-rotate(180deg);
	}

	.dc-scrim-clip {
		position: absolute;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
	}

	.dc-scrim-hole {
		position: absolute;
		box-shadow: 0 0 0 9999px rgba(16, 18, 22, 0);
		transition: box-shadow 120ms var(--ease);
	}

	.dc-scrim-hole--active {
		box-shadow: 0 0 0 9999px rgba(16, 18, 22, 0.48);
	}

	.dc-crop {
		position: absolute;
		box-sizing: border-box;
		border: 2px solid var(--accent);
		cursor: move;
		touch-action: none;
	}

	.dc-crop--full {
		cursor: crosshair;
		border-style: dashed;
	}

	.dc-crop:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.dc-grid {
		position: absolute;
		inset: 0;
		pointer-events: none;
		opacity: 0;
		transition: opacity 120ms var(--ease);
	}

	.dc-crop--dragging .dc-grid,
	.dc-crop:not(.dc-crop--full):hover .dc-grid {
		opacity: 1;
	}

	.dc-grid-line {
		position: absolute;
		background-color: var(--accent);
		opacity: 0.25;
	}

	.dc-grid-line--v1 {
		top: 0;
		bottom: 0;
		left: 33.3333%;
		width: 1px;
	}

	.dc-grid-line--v2 {
		top: 0;
		bottom: 0;
		left: 66.6667%;
		width: 1px;
	}

	.dc-grid-line--h1 {
		left: 0;
		right: 0;
		top: 33.3333%;
		height: 1px;
	}

	.dc-grid-line--h2 {
		left: 0;
		right: 0;
		top: 66.6667%;
		height: 1px;
	}

	/* Resize handles: generous 20x20 hit target with crisp centered visual handle */
	.dc-handle {
		position: absolute;
		width: 20px;
		height: 20px;
		padding: 0;
		border: 0;
		background: transparent;
		transform: translate(-50%, -50%);
		touch-action: none;
	}

	.dc-handle::after {
		content: '';
		position: absolute;
		left: 50%;
		top: 50%;
		width: 10px;
		height: 10px;
		transform: translate(-50%, -50%);
		border-radius: 2px;
		background-color: var(--bg-page);
		border: 2px solid var(--accent);
		box-sizing: border-box;
		transition: transform 100ms var(--ease), background-color 100ms var(--ease);
	}

	.dc-handle:hover::after {
		background-color: var(--accent);
		transform: translate(-50%, -50%) scale(1.12);
	}

	.dc-handle--n::after,
	.dc-handle--s::after {
		width: 18px;
		height: 6px;
		border-radius: 2px;
	}

	.dc-handle--e::after,
	.dc-handle--w::after {
		width: 6px;
		height: 18px;
		border-radius: 2px;
	}

	.dc-handle--nw {
		left: 0;
		top: 0;
		cursor: nwse-resize;
	}

	.dc-handle--n {
		left: 50%;
		top: 0;
		cursor: ns-resize;
	}

	.dc-handle--ne {
		left: 100%;
		top: 0;
		cursor: nesw-resize;
	}

	.dc-handle--e {
		left: 100%;
		top: 50%;
		cursor: ew-resize;
	}

	.dc-handle--se {
		left: 100%;
		top: 100%;
		cursor: nwse-resize;
	}

	.dc-handle--s {
		left: 50%;
		top: 100%;
		cursor: ns-resize;
	}

	.dc-handle--sw {
		left: 0;
		top: 100%;
		cursor: nesw-resize;
	}

	.dc-handle--w {
		left: 0;
		top: 50%;
		cursor: ew-resize;
	}

	.dc-foot {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 16px;
		border-top: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 12px;
		color: var(--ink-muted);
	}

	.dc-back-btn:focus-visible,
	.dc-btn:focus-visible,
	.dc-chip:focus-visible,
	.dc-seg-btn:focus-visible,
	.dc-frame-select:focus-visible,
	.dc-banner-close:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 720px) {
		.dc-backdrop {
			padding: 0;
		}
		.dc-dialog {
			height: 100dvh;
			border-radius: 0;
		}
		.dc-stage {
			padding: 16px;
		}
		.dc-title {
			max-width: 160px;
		}
	}
</style>
