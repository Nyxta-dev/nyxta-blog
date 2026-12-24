<script lang="ts">
	import { MAX_SHORT_CHARS, MAX_TERM_CHARS, type GlossaryDraftForm } from '#lib/glossaryDrafts';
	import type { TopicRecord } from '#lib/server/db';

	let {
		form = $bindable(),
		topics,
		shortNote = '',
		initialFocus = false
	}: {
		form: GlossaryDraftForm;
		topics: TopicRecord[];
		shortNote?: string;
		/** Starts in the first field that still needs an answer. */
		initialFocus?: boolean;
	} = $props();

	const uid = $props.id();
	// svelte-ignore state_referenced_locally
	const startAtTerm = !form.title;
</script>

<div class="fields">
	<div class="field">
		<label for="{uid}-title">Begriff (Pflicht)</label>
		<input
			id="{uid}-title"
			type="text"
			maxlength={MAX_TERM_CHARS}
			autocomplete="off"
			data-initial-focus={initialFocus && startAtTerm ? '' : undefined}
			bind:value={form.title}
		/>
	</div>
	<div class="field">
		<label for="{uid}-short">Kurzdefinition in ein bis zwei Sätzen (Pflicht)</label>
		<textarea
			id="{uid}-short"
			rows="3"
			maxlength={MAX_SHORT_CHARS}
			aria-describedby={shortNote ? `${uid}-short-note` : undefined}
			data-initial-focus={initialFocus && !startAtTerm ? '' : undefined}
			bind:value={form.short}
		></textarea>
		{#if shortNote}<p id="{uid}-short-note" class="note">{shortNote}</p>{/if}
	</div>
	<div class="pair">
		<div class="field">
			<label for="{uid}-topic">Thema (Pflicht)</label>
			<select id="{uid}-topic" bind:value={form.topic}>
				<option value="" disabled>Wählen …</option>
				{#each topics as topic (topic.id)}
					<option value={topic.name}>{topic.name}</option>
				{/each}
			</select>
		</div>
		<div class="field">
			<label for="{uid}-en">Englischer Begriff</label>
			<input
				id="{uid}-en"
				type="text"
				maxlength={MAX_TERM_CHARS}
				autocomplete="off"
				bind:value={form.enTerm}
			/>
		</div>
	</div>
	<div class="field">
		<label for="{uid}-aliases">Synonyme / Kürzel (kommagetrennt)</label>
		<input
			id="{uid}-aliases"
			type="text"
			autocomplete="off"
			aria-describedby="{uid}-aliases-hint"
			bind:value={form.aliases}
		/>
		<p id="{uid}-aliases-hint" class="hint">
			Veröffentlichte Synonyme werden in allen Beiträgen automatisch verlinkt. Deshalb keine sehr
			kurzen oder allgemeinen Wörter eintragen.
		</p>
	</div>
</div>

<style>
	.fields {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.pair {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	label {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	input,
	select,
	textarea {
		width: 100%;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-family: var(--font-display);
		font-size: 13px;
		color: var(--ink-primary);
	}

	input,
	select {
		height: 34px;
		padding: 0 10px;
	}

	textarea {
		padding: 8px 10px;
		line-height: 1.5;
		resize: vertical;
	}

	.hint {
		font-size: 12px;
		line-height: 1.45;
		color: var(--ink-muted);
	}

	.note {
		font-size: 12px;
		font-weight: 500;
		line-height: 1.45;
		color: var(--status-draft);
	}

	@media (max-width: 560px) {
		.pair {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
