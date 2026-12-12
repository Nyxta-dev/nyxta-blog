<script lang="ts">
	import { untrack } from 'svelte';
	import {
		CONTENT_TYPES,
		SECTION_CONFIGS,
		type CmsTemplateRecord,
		type ContentType
	} from '#lib/contentModel';
	import type { FolderOption } from '#lib/folders';

	let {
		templates,
		folderOptions,
		initialFolderId = null,
		initialType = 'beitrag',
		busy = false,
		onCreate,
		onOpenTemplatesManager,
		onClose
	}: {
		templates: CmsTemplateRecord[];
		folderOptions: FolderOption[];
		initialFolderId?: number | null;
		initialType?: ContentType;
		busy?: boolean;
		onCreate: (payload: {
			title: string;
			type: ContentType;
			folder_id: number | null;
			templateId: number | null;
		}) => void;
		onOpenTemplatesManager: () => void;
		onClose: () => void;
	} = $props();

	let selectedType = $state<ContentType>(untrack(() => initialType));
	let selectedFolderId = $state<number | ''>(untrack(() => initialFolderId ?? ''));
	let selectedTemplateId = $state<number | null>(null);
	let titleDraft = $state('');

	const matchingTemplates = $derived(templates.filter((t) => t.type === selectedType));

	// Auto-pick the first matching template for Use Cases / Regeln when switching types
	$effect(() => {
		if (matchingTemplates.length === 0) {
			selectedTemplateId = null;
			return;
		}
		if (selectedTemplateId !== null && matchingTemplates.some((t) => t.id === selectedTemplateId)) {
			return;
		}
		if (selectedType === 'use-case' || selectedType === 'regel') {
			selectedTemplateId = matchingTemplates[0].id;
		} else {
			selectedTemplateId = null;
		}
	});

	function defaultTitleForType(type: ContentType): string {
		switch (type) {
			case 'use-case':
				return 'Neuer Use Case';
			case 'regel':
				return 'Neue Regel';
			case 'glossar':
				return 'Neuer Glossarbegriff';
			case 'vorlage':
				return 'Neue Vorlage';
			case 'leitfaden':
				return 'Neuer Leitfaden';
			default:
				return 'Neuer Entwurf';
		}
	}

	function handleSubmit() {
		if (busy) return;
		onCreate({
			title: titleDraft.trim() || defaultTitleForType(selectedType),
			type: selectedType,
			folder_id: typeof selectedFolderId === 'number' ? selectedFolderId : null,
			templateId: selectedTemplateId
		});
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
	<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="new-post-modal-title">
		<header class="modal-head">
			<h2 id="new-post-modal-title">Neuen Eintrag anlegen</h2>
			<button type="button" class="modal-close" aria-label="Schließen" onclick={onClose}>×</button>
		</header>

		<form
			class="modal-body"
			onsubmit={(e) => {
				e.preventDefault();
				handleSubmit();
			}}
		>
			<div class="field">
				<span class="field-label">Inhaltstyp</span>
				<div class="type-grid" role="group" aria-label="Inhaltstyp wählen">
					{#each CONTENT_TYPES as t (t)}
						<button
							type="button"
							class="type-btn"
							class:type-btn--active={selectedType === t}
							aria-pressed={selectedType === t}
							onclick={() => (selectedType = t)}
						>
							{SECTION_CONFIGS[t].singular}
						</button>
					{/each}
				</div>
			</div>

			<div class="field">
				<div class="field-head">
					<span class="field-label">Vorlage / Gerüst</span>
					<button
						type="button"
						class="link-btn"
						onclick={() => {
							onClose();
							onOpenTemplatesManager();
						}}
					>
						Vorlagen verwalten
					</button>
				</div>
				<div class="tpl-choices">
					<button
						type="button"
						class="tpl-choice"
						class:tpl-choice--active={selectedTemplateId === null}
						onclick={() => (selectedTemplateId = null)}
					>
						<span class="tpl-choice-title">Leer starten</span>
						<span class="tpl-choice-desc">Ohne vorgegebenen Text oder Metadaten</span>
					</button>
					{#each matchingTemplates as tpl (tpl.id)}
						<button
							type="button"
							class="tpl-choice"
							class:tpl-choice--active={selectedTemplateId === tpl.id}
							onclick={() => (selectedTemplateId = tpl.id)}
						>
							<span class="tpl-choice-title">{tpl.name}</span>
							{#if tpl.description}
								<span class="tpl-choice-desc">{tpl.description}</span>
							{/if}
						</button>
					{/each}
				</div>
			</div>

			<div class="form-row-2">
				<label class="field">
					<span class="field-label">Titel (optional)</span>
					<input
						type="text"
						bind:value={titleDraft}
						placeholder={defaultTitleForType(selectedType)}
					/>
				</label>

				<label class="field">
					<span class="field-label">Zielordner</span>
					<select bind:value={selectedFolderId}>
						<option value="">Ohne Ordner</option>
						{#each folderOptions as opt (opt.id)}
							<option value={opt.id}>{opt.pathLabel}</option>
						{/each}
					</select>
				</label>
			</div>

			<div class="modal-actions">
				<button type="button" class="mini-btn" onclick={onClose}>Abbrechen</button>
				<button type="submit" class="btn btn--primary btn--sm" disabled={busy}>
					{busy ? 'Legt an …' : 'Erstellen'}
				</button>
			</div>
		</form>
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
		max-height: 86vh;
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
		gap: 14px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.field-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.field-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.link-btn {
		border: 0;
		padding: 0;
		background: transparent;
		font-size: 12px;
		color: var(--accent);
		cursor: pointer;
	}

	.link-btn:hover {
		text-decoration: underline;
	}

	.type-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 6px;
	}

	.type-btn {
		height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12.5px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.type-btn--active {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.tpl-choices {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-height: 200px;
		overflow-y: auto;
	}

	.tpl-choice {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		padding: 8px 10px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		text-align: left;
		cursor: pointer;
	}

	.tpl-choice--active {
		border-color: var(--accent);
		background-color: var(--accent-soft);
	}

	.tpl-choice-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.tpl-choice-desc {
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.form-row-2 {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}

	.field input,
	.field select {
		height: 34px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.modal-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding-top: 4px;
	}

	.btn--sm {
		height: 32px;
		padding: 0 14px;
		font-size: 12.5px;
	}

	.mini-btn {
		height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12.5px;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	@media (max-width: 560px) {
		.type-grid,
		.form-row-2 {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
