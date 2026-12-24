<script lang="ts">
	import {
		createGlossaryDraft,
		findExistingEntry,
		MAX_TERM_CHARS,
		type CreatedGlossaryDraft,
		type ExistingGlossaryEntry,
		type GlossaryDraftForm
	} from '#lib/glossaryDrafts';
	import type { TopicRecord } from '#lib/server/db';
	import CmsDialog from './CmsDialog.svelte';
	import GlossaryExistingEntry from './GlossaryExistingEntry.svelte';
	import GlossaryTermFields from './GlossaryTermFields.svelte';

	let {
		term,
		topic,
		topics,
		onCreated,
		onClose
	}: {
		term: string;
		topic: string;
		topics: TopicRecord[];
		onCreated: (draft: CreatedGlossaryDraft) => void;
		onClose: () => void;
	} = $props();

	let dialog: CmsDialog;
	// svelte-ignore state_referenced_locally
	let form = $state<GlossaryDraftForm>({
		title: term.slice(0, MAX_TERM_CHARS),
		short: '',
		topic: topics.some((t) => t.name === topic) ? topic : '',
		aliases: '',
		enTerm: ''
	});
	let busy = $state(false);
	let problem = $state('');
	/** Found while typing the term. */
	let known = $state<ExistingGlossaryEntry | null>(null);
	/** Found when creating, then a synonym or the English name is taken. */
	let conflict = $state<ExistingGlossaryEntry | null>(null);
	const existing = $derived(known ?? conflict);
	const complete = $derived(Boolean(form.title.trim() && form.short.trim() && form.topic));

	$effect(() => {
		const title = form.title.trim();
		known = null;
		if (!title) return;
		const lookup = new AbortController();
		const timer = setTimeout(async () => {
			const found = await findExistingEntry(title, lookup.signal);
			if (!lookup.signal.aborted) known = found;
		}, 250);
		return () => {
			clearTimeout(timer);
			lookup.abort();
		};
	});

	async function create() {
		if (busy || known || !complete) return;
		busy = true;
		problem = '';
		conflict = null;
		const result = await createGlossaryDraft(form);
		busy = false;
		if ('created' in result) {
			dialog.close();
			onCreated(result.created);
		} else if (result.existing) {
			conflict = result.existing;
		} else {
			problem = result.problem;
		}
	}
</script>

<CmsDialog bind:this={dialog} title="Ins Glossar aufnehmen" {busy} {onClose}>
	<form
		class="glossary-form"
		aria-busy={busy}
		onsubmit={(e) => {
			e.preventDefault();
			void create();
		}}
	>
		<p class="desc">
			Der Begriff entsteht als Entwurf für die Redaktion. Dieser Beitrag bleibt unverändert, verlinkt
			wird nach dem Veröffentlichen automatisch.
		</p>

		<GlossaryTermFields bind:form {topics} initialFocus />

		<div role="status">
			{#if existing}<GlossaryExistingEntry entry={existing} />{/if}
		</div>
		{#if problem}
			<p class="problem" role="alert">{problem}</p>
		{/if}

		<div class="actions">
			<button type="button" class="btn btn--ghost" onclick={() => !busy && dialog.close()}>
				Abbrechen
			</button>
			<button type="submit" class="btn btn--primary" disabled={!complete || Boolean(known)}>
				{busy ? 'Legt an …' : 'Als Entwurf anlegen'}
			</button>
		</div>
	</form>
</CmsDialog>

<style>
	.glossary-form {
		display: flex;
		flex-direction: column;
		gap: 14px;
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
		color: var(--status-danger);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
	}
</style>
