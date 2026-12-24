<script lang="ts">
	import { onMount, tick } from 'svelte';
	import {
		createSelectedDrafts,
		findGlossaryTerms,
		type CreatedGlossaryDraft,
		type ExistingGlossaryEntry,
		type GlossaryDraftForm,
		type GlossarySuggestion
	} from '#lib/glossaryDrafts';
	import type { TopicRecord } from '#lib/server/db';
	import CmsDialog from './CmsDialog.svelte';
	import GlossaryExistingEntry from './GlossaryExistingEntry.svelte';
	import GlossaryTermFields from './GlossaryTermFields.svelte';

	interface Entry {
		found: GlossarySuggestion;
		selected: boolean;
		form: GlossaryDraftForm;
		problem: string;
		existing?: ExistingGlossaryEntry;
	}

	let {
		postId,
		title,
		body_md,
		topic,
		topics,
		onCreated,
		onClose
	}: {
		postId: number;
		title: string;
		body_md: string;
		topic: string;
		topics: TopicRecord[];
		onCreated: (draft: CreatedGlossaryDraft) => void;
		onClose: () => void;
	} = $props();

	let dialog: CmsDialog;
	let closeEl: HTMLButtonElement;
	let entries = $state<Entry[]>([]);
	let searching = $state(true);
	let creating = $state(false);
	let status = $state('');
	let problem = $state('');
	const selectedCount = $derived(entries.filter((e) => e.selected).length);

	const leaving = new AbortController();
	onMount(() => {
		void search();
		return () => leaving.abort();
	});

	async function search() {
		searching = true;
		problem = '';
		status = 'Claude liest den Beitrag. Das kann eine Minute dauern …';
		const result = await findGlossaryTerms(postId, { title, body_md }, leaving.signal);
		searching = false;
		if ('problem' in result) {
			status = '';
			problem = result.problem;
			return;
		}
		const ownTopic = topics.some((t) => t.name === topic) ? topic : '';
		entries = result.terms.map((found) => ({
			found,
			selected: true,
			form: {
				title: found.term,
				short: found.short,
				topic: ownTopic,
				aliases: found.aliases.join(', '),
				enTerm: ''
			},
			problem: ''
		}));
		status =
			entries.length === 0
				? 'Claude hat keine fehlenden Fachbegriffe gefunden.'
				: entries.length === 1
					? '1 Fachbegriff gefunden, der im Glossar fehlt.'
					: `${entries.length} Fachbegriffe gefunden, die im Glossar fehlen.`;
	}

	async function create() {
		if (creating || selectedCount === 0) return;
		creating = true;
		const total = selectedCount;
		const done = new Set<Entry>();
		status = `Legt ${total === 1 ? 'den Entwurf' : `${total} Entwürfe`} an …`;
		await createSelectedDrafts(entries, (entry, result) => {
			if ('created' in result) {
				done.add(entry);
				onCreated(result.created);
			} else {
				entry.problem = result.problem;
				entry.existing = result.existing;
			}
		});
		entries = entries.filter((e) => !done.has(e));
		const failed = total - done.size;
		status = [
			done.size > 0
				? `${done.size === 1 ? '1 Entwurf' : `${done.size} Entwürfe`} angelegt, zu finden in der Liste der Beiträge.`
				: '',
			failed > 0 ? `${failed} nicht angelegt, der Grund steht beim Begriff.` : ''
		]
			.filter(Boolean)
			.join(' ');
		creating = false;
		await tick();
		if (selectedCount === 0) closeEl.focus();
	}
</script>

<CmsDialog bind:this={dialog} title="Fachbegriffe finden" busy={creating} {onClose}>
	<form
		class="finder"
		aria-busy={searching || creating}
		onsubmit={(e) => {
			e.preventDefault();
			void create();
		}}
	>
		<p class="status" role="status">{status}</p>
		{#if problem}
			<div class="problem" role="alert">{problem}</div>
		{/if}

		{#if entries.length > 0}
			<p class="desc">
				Definitionen und Synonyme sind ungeprüfte Vorschläge der KI. Ausgewählte Begriffe entstehen
				als Entwurf, veröffentlicht wird nichts.
			</p>
			<ul class="entries">
				{#each entries as entry (entry.found.term)}
					<li>
						<fieldset class="entry">
							<legend class="sr-only">{entry.found.term}</legend>
							<label class="pick">
								<input type="checkbox" bind:checked={entry.selected} />
								<span>{entry.form.title || entry.found.term}</span>
							</label>
							<p class="place">
								<span class="sr-only">Fundstelle:</span>
								„{entry.found.before}<strong>{entry.found.term}</strong>{entry.found.after}“
							</p>
							{#if entry.existing}
								<GlossaryExistingEntry entry={entry.existing} />
							{:else if entry.problem}
								<p class="problem">{entry.problem}</p>
							{/if}
							{#if entry.selected}
								<GlossaryTermFields
									bind:form={entry.form}
									{topics}
									shortNote="Vorschlag der KI, ungeprüft"
								/>
							{/if}
						</fieldset>
					</li>
				{/each}
			</ul>
		{/if}

		<div class="actions">
			<button
				bind:this={closeEl}
				type="button"
				class="btn btn--ghost"
				onclick={() => !creating && dialog.close()}
			>
				{searching ? 'Abbrechen' : 'Schließen'}
			</button>
			{#if problem}
				<button
					type="button"
					class="btn btn--primary"
					onclick={() => {
						closeEl.focus();
						void search();
					}}
				>
					Erneut versuchen
				</button>
			{:else if entries.length > 0}
				<button type="submit" class="btn btn--primary" disabled={selectedCount === 0}>
					{#if creating}
						Legt an …
					{:else if selectedCount === 1}
						1 Entwurf anlegen
					{:else}
						{selectedCount} Entwürfe anlegen
					{/if}
				</button>
			{/if}
		</div>
	</form>
</CmsDialog>

<style>
	.finder {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.status {
		font-size: 13px;
		font-weight: 500;
		line-height: 1.5;
		color: var(--ink-primary);
	}

	.desc {
		font-size: 13px;
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.problem {
		padding: 8px 10px;
		border: 1px solid var(--status-danger);
		border-radius: var(--radius-sm);
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--status-danger);
	}

	.entries {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.entry {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
		margin: 0;
		padding: 12px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
	}

	.pick {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 28px;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--ink-primary);
		overflow-wrap: anywhere;
		cursor: pointer;
	}

	.pick input {
		flex: none;
		width: 16px;
		height: 16px;
		accent-color: var(--accent);
	}

	.place {
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--ink-secondary);
		overflow-wrap: anywhere;
	}

	.place strong {
		font-weight: 600;
		color: var(--ink-primary);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
	}
</style>
