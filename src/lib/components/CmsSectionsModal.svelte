<script lang="ts">
	import {
		CONTENT_TYPES,
		SECTION_CONFIGS,
		type ContentType,
		type SectionSettingRecord
	} from '#lib/contentModel';
	import type { Post } from '#lib/server/db';

	let {
		sections,
		posts,
		onClose,
		onSectionsUpdated
	}: {
		sections: SectionSettingRecord[];
		posts: Post[];
		onClose: () => void;
		onSectionsUpdated: (nextSections: SectionSettingRecord[]) => void;
	} = $props();

	let busyType = $state<ContentType | null>(null);
	let errorMsg = $state('');

	function isVisible(type: ContentType): boolean {
		return sections.find((s) => s.type === type)?.visible ?? true;
	}

	function countsForType(type: ContentType): { total: number; published: number } {
		let total = 0;
		let published = 0;
		for (const p of posts) {
			if (p.type !== type) continue;
			total++;
			if (p.status === 'published') published++;
		}
		return { total, published };
	}

	async function toggleSection(type: ContentType) {
		if (busyType) return;
		const nextVisible = !isVisible(type);
		busyType = type;
		errorMsg = '';
		try {
			const res = await fetch('/api/sections', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ type, visible: nextVisible })
			});
			const data = (await res.json()) as {
				sections?: SectionSettingRecord[];
				message?: string;
			};
			if (!res.ok || !data.sections) {
				throw new Error(data.message || 'Sichtbarkeit konnte nicht aktualisiert werden');
			}
			onSectionsUpdated(data.sections);
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Fehler beim Speichern';
		} finally {
			busyType = null;
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') onClose();
	}}
/>

<div
	class="modal-backdrop"
	role="presentation"
	onclick={(e) => e.target === e.currentTarget && onClose()}
>
	<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="sections-modal-title">
		<header class="modal-head">
			<h2 id="sections-modal-title">Bereiche &amp; Navbar-Sichtbarkeit</h2>
			<button type="button" class="modal-close" aria-label="Schließen" onclick={onClose}>×</button>
		</header>

		<div class="modal-body">
			<p class="modal-desc">
				Steuere, welche Bereiche bereits öffentlich in der Navigation, auf der Startseite, in der
				Suche und in Feeds erscheinen. Ausgeblendete Bereiche bleiben im CMS bearbeitbar und für
				angemeldete Redakteure als Vorschau erreichbar; Besucher erhalten 404.
			</p>

			{#if errorMsg}
				<p class="modal-error" role="alert">{errorMsg}</p>
			{/if}

			<ul class="section-manage-list">
				{#each CONTENT_TYPES as type (type)}
					{@const cfg = SECTION_CONFIGS[type]}
					{@const visible = isVisible(type)}
					{@const counts = countsForType(type)}
					<li class="section-manage-row" class:section-manage-row--hidden={!visible}>
						<div class="section-info">
							<div class="section-title-line">
								<span class="section-name">{cfg.label}</span>
								<code class="mono section-path">{cfg.path}</code>
							</div>
							<span class="mono section-counts">
								{counts.published} live · {counts.total} gesamt
							</span>
						</div>

						<button
							type="button"
							class="vis-toggle"
							class:vis-toggle--on={visible}
							role="switch"
							aria-checked={visible}
							disabled={busyType !== null}
							onclick={() => void toggleSection(type)}
						>
							<span class="vis-dot" aria-hidden="true"></span>
							<span>
								{#if busyType === type}
									Speichert …
								{:else if visible}
									Sichtbar
								{:else}
									Ausgeblendet
								{/if}
							</span>
						</button>
					</li>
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
		max-width: 580px;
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

	.section-manage-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.section-manage-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 12px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
	}

	.section-manage-row--hidden {
		opacity: 0.78;
	}

	.section-info {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	.section-title-line {
		display: flex;
		align-items: baseline;
		gap: 8px;
		flex-wrap: wrap;
	}

	.section-name {
		font-size: 13.5px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.section-path {
		font-size: 11.5px;
		color: var(--ink-muted);
	}

	.section-counts {
		font-size: 11.5px;
		color: var(--ink-secondary);
	}

	.vis-toggle {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 7px;
		height: 30px;
		padding: 0 11px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.vis-toggle--on {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.vis-toggle:disabled {
		opacity: 0.55;
		cursor: wait;
	}

	.vis-dot {
		width: 7px;
		height: 7px;
		border-radius: 999px;
		background-color: var(--ink-muted);
	}

	.vis-toggle--on .vis-dot {
		background-color: var(--accent);
	}

	.vis-toggle:focus-visible,
	.modal-close:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
