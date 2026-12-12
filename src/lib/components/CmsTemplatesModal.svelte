<script lang="ts">
	import {
		CONTENT_TYPES,
		SECTION_CONFIGS,
		SECTION_SHORT_CODES,
		defaultLicenseForType,
		type CmsTemplateRecord,
		type ContentMeta,
		type ContentType
	} from '#lib/contentModel';
	import type { Post, TopicRecord } from '#lib/server/db';

	let {
		templates,
		topics,
		currentPost = null,
		onClose,
		onTemplatesUpdated
	}: {
		templates: CmsTemplateRecord[];
		topics: TopicRecord[];
		currentPost?: Post | null;
		onClose: () => void;
		onTemplatesUpdated: (nextTemplates: CmsTemplateRecord[]) => void;
	} = $props();

	let viewMode = $state<'list' | 'form'>('list');
	let filterType = $state<ContentType | 'all'>('all');
	let editingId = $state<number | null>(null);
	let busy = $state(false);
	let errorMsg = $state('');

	// Form fields
	let fName = $state('');
	let fDescription = $state('');
	let fType = $state<ContentType>('use-case');
	let fTopic = $state('');
	let fTags = $state('');
	let fReviewInterval = $state('6m');
	let fLicense = $state('CC-BY-SA-4.0');
	let fBodyMd = $state('');
	// Type-specific defaults
	let fSeverity = $state('');
	let fMaturity = $state('');
	let fDataSources = $state('');
	let fMitreAttack = $state('');
	let fFalsePositives = $state('');
	let fFormat = $state('');
	let fRuleFile = $state('');
	let fTestedWith = $state('');
	let fAudience = $state('');
	let fEstimatedTime = $state('');
	let fShort = $state('');

	const filteredTemplates = $derived(
		filterType === 'all' ? templates : templates.filter((t) => t.type === filterType)
	);

	function csvToList(raw: string): string[] {
		return raw
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
	}

	function startCreate(type: ContentType = 'use-case') {
		editingId = null;
		fName = '';
		fDescription = '';
		fType = type;
		fTopic = topics[0]?.name || 'Detection Engineering';
		fTags = '';
		fReviewInterval = type === 'use-case' || type === 'regel' ? '6m' : '12m';
		fLicense = defaultLicenseForType(type);
		fBodyMd = '';
		fSeverity = '';
		fMaturity = '';
		fDataSources = '';
		fMitreAttack = '';
		fFalsePositives = '';
		fFormat = '';
		fRuleFile = '';
		fTestedWith = '';
		fAudience = '';
		fEstimatedTime = '';
		fShort = '';
		errorMsg = '';
		viewMode = 'form';
	}

	function startFromCurrentPost() {
		if (!currentPost) return;
		editingId = null;
		fName = `${currentPost.title} (Vorlage)`;
		fDescription = currentPost.excerpt || '';
		fType = currentPost.type;
		fTopic = currentPost.topic || topics[0]?.name || 'Detection Engineering';
		fTags = (currentPost.tags ?? []).join(', ');
		fReviewInterval = currentPost.review_interval || '6m';
		fLicense = currentPost.license || defaultLicenseForType(currentPost.type);
		fBodyMd = currentPost.body_md || '';
		const m = currentPost.meta ?? {};
		fSeverity = m.severity || '';
		fMaturity = m.maturity || '';
		fDataSources = (m.data_sources ?? []).join(', ');
		fMitreAttack = (m.mitre_attack ?? []).join(', ');
		fFalsePositives = (m.false_positives ?? []).join(', ');
		fFormat = m.format || '';
		fRuleFile = m.rule_file || '';
		fTestedWith = (m.tested_with ?? []).join(', ');
		fAudience = m.audience || '';
		fEstimatedTime = m.estimated_time || '';
		fShort = m.short || '';
		errorMsg = '';
		viewMode = 'form';
	}

	function startEdit(tpl: CmsTemplateRecord) {
		editingId = tpl.id;
		fName = tpl.name;
		fDescription = tpl.description;
		fType = tpl.type;
		fTopic = tpl.topic;
		fTags = (tpl.tags ?? []).join(', ');
		fReviewInterval = tpl.review_interval || '6m';
		fLicense = tpl.license || defaultLicenseForType(tpl.type);
		fBodyMd = tpl.body_md;
		const m = tpl.meta ?? {};
		fSeverity = m.severity || '';
		fMaturity = m.maturity || '';
		fDataSources = (m.data_sources ?? []).join(', ');
		fMitreAttack = (m.mitre_attack ?? []).join(', ');
		fFalsePositives = (m.false_positives ?? []).join(', ');
		fFormat = m.format || '';
		fRuleFile = m.rule_file || '';
		fTestedWith = (m.tested_with ?? []).join(', ');
		fAudience = m.audience || '';
		fEstimatedTime = m.estimated_time || '';
		fShort = m.short || '';
		errorMsg = '';
		viewMode = 'form';
	}

	function buildMetaPayload(): ContentMeta {
		const meta: ContentMeta = {};
		if (fType === 'use-case') {
			if (fSeverity.trim()) meta.severity = fSeverity.trim();
			if (fMaturity.trim()) meta.maturity = fMaturity.trim();
			const ds = csvToList(fDataSources);
			if (ds.length) meta.data_sources = ds;
			const mitre = csvToList(fMitreAttack).map((s) => s.toUpperCase());
			if (mitre.length) meta.mitre_attack = mitre;
			const fp = csvToList(fFalsePositives);
			if (fp.length) meta.false_positives = fp;
		} else if (fType === 'regel') {
			if (fFormat.trim()) meta.format = fFormat.trim();
			if (fRuleFile.trim()) meta.rule_file = fRuleFile.trim();
			const tw = csvToList(fTestedWith);
			if (tw.length) meta.tested_with = tw;
			const mitre = csvToList(fMitreAttack).map((s) => s.toUpperCase());
			if (mitre.length) meta.mitre_attack = mitre;
		} else if (fType === 'vorlage') {
			if (fAudience.trim()) meta.audience = fAudience.trim();
		} else if (fType === 'leitfaden') {
			if (fEstimatedTime.trim()) meta.estimated_time = fEstimatedTime.trim();
		} else if (fType === 'glossar') {
			if (fShort.trim()) meta.short = fShort.trim();
		}
		return meta;
	}

	async function handleSave() {
		if (!fName.trim() || busy) return;
		busy = true;
		errorMsg = '';
		const payload = {
			name: fName.trim(),
			description: fDescription.trim(),
			type: fType,
			topic: fTopic.trim() || topics[0]?.name || 'Detection Engineering',
			tags: csvToList(fTags),
			review_interval: fReviewInterval.trim() || null,
			license: fLicense.trim() || defaultLicenseForType(fType),
			meta: buildMetaPayload(),
			body_md: fBodyMd
		};
		try {
			const res = await fetch(editingId ? `/api/templates/${editingId}` : '/api/templates', {
				method: editingId ? 'PATCH' : 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});
			const data = (await res.json()) as { templates?: CmsTemplateRecord[]; message?: string };
			if (!res.ok || !data.templates) {
				throw new Error(data.message || 'Vorlage konnte nicht gespeichert werden');
			}
			onTemplatesUpdated(data.templates);
			viewMode = 'list';
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Fehler beim Speichern';
		} finally {
			busy = false;
		}
	}

	async function handleDelete(tpl: CmsTemplateRecord) {
		if (busy) return;
		busy = true;
		errorMsg = '';
		try {
			const res = await fetch(`/api/templates/${tpl.id}`, { method: 'DELETE' });
			const data = (await res.json()) as { templates?: CmsTemplateRecord[]; message?: string };
			if (!res.ok || !data.templates) {
				throw new Error(data.message || 'Vorlage konnte nicht gelöscht werden');
			}
			onTemplatesUpdated(data.templates);
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Fehler beim Löschen';
		} finally {
			busy = false;
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') {
			if (viewMode === 'form') viewMode = 'list';
			else onClose();
		}
	}}
/>

<div
	class="modal-backdrop"
	role="presentation"
	onclick={(e) => e.target === e.currentTarget && onClose()}
>
	<div
		class="modal-card"
		role="dialog"
		aria-modal="true"
		aria-labelledby="templates-modal-title"
	>
		<header class="modal-head">
			<h2 id="templates-modal-title">
				{#if viewMode === 'form'}
					{editingId ? 'Vorlage bearbeiten' : 'Neue Vorlage anlegen'}
				{:else}
					Vorlagen für Einträge (Blueprints)
				{/if}
			</h2>
			<button type="button" class="modal-close" aria-label="Schließen" onclick={onClose}>×</button>
		</header>

		<div class="modal-body">
			{#if errorMsg}
				<p class="modal-error" role="alert">{errorMsg}</p>
			{/if}

			{#if viewMode === 'list'}
				<p class="modal-desc">
					Lege eigene Gerüste für Use Cases, Regeln oder andere Inhaltstypen an. Beim Klick auf
					<strong>Neu</strong> kannst du eine Vorlage auswählen und startest direkt mit passender
					Gliederung und Standard-Metadaten (inkl. Git-Sync unter <code>cms-templates/</code>).
				</p>

				<div class="tpl-toolbar">
					<div class="tpl-filters" role="group" aria-label="Vorlagen nach Typ filtern">
						<button
							type="button"
							class="mini-btn"
							class:mini-btn--accent={filterType === 'all'}
							onclick={() => (filterType = 'all')}
						>
							Alle ({templates.length})
						</button>
						{#each CONTENT_TYPES as t (t)}
							{@const cnt = templates.filter((tpl) => tpl.type === t).length}
							{#if cnt > 0 || t === 'use-case' || t === 'regel'}
								<button
									type="button"
									class="mini-btn"
									class:mini-btn--accent={filterType === t}
									onclick={() => (filterType = t)}
								>
									{SECTION_CONFIGS[t].label} ({cnt})
								</button>
							{/if}
						{/each}
					</div>

					<div class="tpl-create-btns">
						{#if currentPost}
							<button
								type="button"
								class="mini-btn"
								onclick={startFromCurrentPost}
								title="Struktur & Metadaten des offenen Eintrags übernehmen"
							>
								Aus aktuellem Entwurf
							</button>
						{/if}
						<button
							type="button"
							class="btn btn--primary btn--sm"
							onclick={() => startCreate(filterType === 'all' ? 'use-case' : filterType)}
						>
							+ Neue Vorlage
						</button>
					</div>
				</div>

				{#if filteredTemplates.length === 0}
					<p class="tpl-empty">Noch keine Vorlagen für diesen Typ vorhanden.</p>
				{:else}
					<ul class="tpl-list">
						{#each filteredTemplates as tpl (tpl.id)}
							<li class="tpl-row">
								<div class="tpl-info">
									<div class="tpl-title-line">
										<span class="type-pill mono">{SECTION_SHORT_CODES[tpl.type]}</span>
										<span class="tpl-name">{tpl.name}</span>
										<span class="mono tpl-meta-hint">{tpl.topic} · {tpl.license}</span>
									</div>
									{#if tpl.description}
										<p class="tpl-desc">{tpl.description}</p>
									{/if}
								</div>
								<div class="tpl-actions">
									<button type="button" class="mini-btn" onclick={() => startEdit(tpl)}>
										Bearbeiten
									</button>
									<button
										type="button"
										class="mini-btn mini-btn--danger"
										disabled={busy}
										onclick={() => void handleDelete(tpl)}
									>
										Löschen
									</button>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			{:else}
				<form
					class="tpl-form"
					onsubmit={(e) => {
						e.preventDefault();
						void handleSave();
					}}
				>
					<div class="form-grid-2">
						<label class="field">
							<span>Vorlagenname *</span>
							<input
								type="text"
								bind:value={fName}
								required
								placeholder="z. B. Use Case (Netzwerk)"
							/>
						</label>

						<label class="field">
							<span>Inhaltstyp</span>
							<select
								bind:value={fType}
								onchange={() => {
									fLicense = defaultLicenseForType(fType);
									if (!editingId) {
										fReviewInterval = fType === 'use-case' || fType === 'regel' ? '6m' : '12m';
									}
								}}
							>
								{#each CONTENT_TYPES as t (t)}
									<option value={t}>{SECTION_CONFIGS[t].label}</option>
								{/each}
							</select>
						</label>
					</div>

					<label class="field">
						<span>Kurzbeschreibung (im „Neu“-Dialog angezeigt)</span>
						<input
							type="text"
							bind:value={fDescription}
							placeholder="Wofür diese Vorlage gedacht ist …"
						/>
					</label>

					<div class="form-grid-4">
						<label class="field">
							<span>Standard-Thema</span>
							<input type="text" bind:value={fTopic} list="tpl-topics-list" />
							<datalist id="tpl-topics-list">
								{#each topics as tp (tp.id)}
									<option value={tp.name}></option>
								{/each}
							</datalist>
						</label>
						<label class="field">
							<span>Tags (Komma)</span>
							<input type="text" bind:value={fTags} placeholder="siem, zeek" />
						</label>
						<label class="field">
							<span>Prüfintervall</span>
							<input type="text" bind:value={fReviewInterval} placeholder="6m" />
						</label>
						<label class="field">
							<span>Lizenz</span>
							<input type="text" bind:value={fLicense} placeholder="CC-BY-SA-4.0" />
						</label>
					</div>

					{#if fType === 'use-case'}
						<fieldset class="meta-box">
							<legend>Standard-Metadaten (Use Case)</legend>
							<div class="form-grid-2">
								<label class="field">
									<span>Schweregrad (`severity`)</span>
									<input type="text" bind:value={fSeverity} placeholder="mittel" />
								</label>
								<label class="field">
									<span>Reifegrad (`maturity`)</span>
									<input type="text" bind:value={fMaturity} placeholder="entwurf" />
								</label>
							</div>
							<div class="form-grid-2">
								<label class="field">
									<span>Datenquellen (Komma)</span>
									<input type="text" bind:value={fDataSources} placeholder="Zeek conn.log, DNS-Logs" />
								</label>
								<label class="field">
									<span>MITRE ATT&amp;CK (Komma)</span>
									<input type="text" bind:value={fMitreAttack} placeholder="T1071, T1573" />
								</label>
							</div>
							<label class="field">
								<span>Bekannte Fehlalarme (Komma)</span>
								<input type="text" bind:value={fFalsePositives} placeholder="Updater, Monitoring" />
							</label>
						</fieldset>
					{:else if fType === 'regel'}
						<fieldset class="meta-box">
							<legend>Standard-Metadaten (Regel)</legend>
							<div class="form-grid-2">
								<label class="field">
									<span>Regelformat (`format`)</span>
									<input type="text" bind:value={fFormat} placeholder="Sigma" />
								</label>
								<label class="field">
									<span>Regeldatei (`rule_file`)</span>
									<input type="text" bind:value={fRuleFile} placeholder="rules/sigma/beispiel.yml" />
								</label>
							</div>
							<div class="form-grid-2">
								<label class="field">
									<span>Getestet mit (Komma)</span>
									<input type="text" bind:value={fTestedWith} placeholder="Elastic 8.x, Sigma CLI" />
								</label>
								<label class="field">
									<span>MITRE ATT&amp;CK (Komma)</span>
									<input type="text" bind:value={fMitreAttack} placeholder="T1110" />
								</label>
							</div>
						</fieldset>
					{:else if fType === 'vorlage'}
						<label class="field">
							<span>Zielgruppe (`audience`)</span>
							<input type="text" bind:value={fAudience} placeholder="KMU-Security-Teams" />
						</label>
					{:else if fType === 'leitfaden'}
						<label class="field">
							<span>Geschätzte Dauer (`estimated_time`)</span>
							<input type="text" bind:value={fEstimatedTime} placeholder="45 Min." />
						</label>
					{:else if fType === 'glossar'}
						<label class="field">
							<span>Kurzdefinition-Hinweis (`short`)</span>
							<input type="text" bind:value={fShort} placeholder="Kompakte Begriffserklärung …" />
						</label>
					{/if}

					<label class="field">
						<span>Markdown-Gerüst (Inhalt der Vorlage)</span>
						<textarea
							rows="10"
							class="mono body-textarea"
							bind:value={fBodyMd}
							placeholder="## Ziel&#10;&#10;..."
						></textarea>
					</label>

					<div class="form-actions">
						<button type="button" class="mini-btn" onclick={() => (viewMode = 'list')}>
							Zurück
						</button>
						<button type="submit" class="btn btn--primary btn--sm" disabled={busy || !fName.trim()}>
							{busy ? 'Speichert …' : editingId ? 'Vorlage aktualisieren' : 'Vorlage anlegen'}
						</button>
					</div>
				</form>
			{/if}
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
		max-width: 720px;
		max-height: 88vh;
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

	.tpl-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.tpl-filters,
	.tpl-create-btns {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
	}

	.tpl-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.tpl-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 12px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
	}

	.tpl-info {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	.tpl-title-line {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.type-pill {
		display: inline-flex;
		align-items: center;
		height: 20px;
		padding: 0 6px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 10.5px;
		font-weight: 600;
		color: var(--accent);
	}

	.tpl-name {
		font-size: 13.5px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.tpl-meta-hint {
		font-size: 11px;
		color: var(--ink-muted);
	}

	.tpl-desc {
		font-size: 12.5px;
		color: var(--ink-secondary);
		line-height: 1.4;
	}

	.tpl-actions {
		flex: none;
		display: flex;
		gap: 4px;
	}

	.tpl-empty {
		font-size: 13px;
		color: var(--ink-muted);
		padding: 16px 0;
	}

	.tpl-form {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.form-grid-2 {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}

	.form-grid-4 {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 10px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.field input,
	.field select,
	.field textarea {
		padding: 7px 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.body-textarea {
		font-size: 12.5px;
		line-height: 1.5;
		resize: vertical;
	}

	.meta-box {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 10px 12px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
	}

	.meta-box legend {
		padding: 0 4px;
		font-size: 11.5px;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.form-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding-top: 4px;
	}

	.btn--sm {
		height: 32px;
		padding: 0 12px;
		font-size: 12.5px;
	}

	.mini-btn {
		height: 28px;
		padding: 0 9px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		background-color: var(--bg-page);
		font-size: 12px;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.mini-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.mini-btn--accent {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.mini-btn--danger {
		color: var(--status-danger);
	}

	@media (max-width: 680px) {
		.form-grid-2,
		.form-grid-4 {
			grid-template-columns: 1fr;
		}
	}
</style>
