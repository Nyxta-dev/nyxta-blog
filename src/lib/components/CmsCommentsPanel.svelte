<script lang="ts">
	import { tick, untrack } from 'svelte';
	import type { PostComment, PostCommentCategory } from '#lib/server/db';
	import { collabColorForHandle } from '#lib/collabClient';
	import { openTask } from '#lib/claudeMention';
	import { wordChange } from '#lib/wordChange';

	let {
		comments,
		activeCommentId = null,
		pendingQuote = '',
		submitting = false,
		composerFocusNonce = 0,
		spellcheckConfigured = false,
		spellcheckModel = '',
		spellcheckRunning = false,
		canRunSpellcheck = false,
		applyingSuggestionId = null,
		errorNotice = '',
		onClose,
		onClearQuote,
		onCreateComment,
		onReplyComment,
		onToggleResolve,
		onDeleteComment,
		onJumpToQuote,
		onRunSpellcheck,
		onApplySuggestion,
		askingIds = [],
		claudeErrors = {},
		tasksRunning = false,
		tasksNote = '',
		onAskClaude,
		onRunTasks
	}: {
		comments: PostComment[];
		activeCommentId?: string | null;
		pendingQuote?: string;
		submitting?: boolean;
		composerFocusNonce?: number;
		spellcheckConfigured?: boolean;
		spellcheckModel?: string;
		spellcheckRunning?: boolean;
		canRunSpellcheck?: boolean;
		applyingSuggestionId?: string | null;
		/** Repeated here on small screens, where the panel covers the page's own notice. */
		errorNotice?: string;
		onClose: () => void;
		onClearQuote: () => void;
		onCreateComment: (quote: string, body: string, suggestion?: string) => Promise<boolean>;
		onReplyComment: (commentId: string, body: string, suggestion?: string) => Promise<boolean>;
		onToggleResolve: (commentId: string, resolved: boolean) => Promise<void>;
		onDeleteComment: (commentId: string) => Promise<void>;
		onJumpToQuote: (commentId: string) => void;
		onRunSpellcheck?: () => Promise<void>;
		onApplySuggestion?: (comment: PostComment) => Promise<void>;
		/** Saves the reply and lets Claude answer; true once the reply is saved. */
		onAskClaude?: (commentId: string, body: string) => Promise<boolean>;
		/** Comments that Claude is answering right now. */
		askingIds?: string[];
		/** Why Claude could not answer, by comment. */
		claudeErrors?: Record<string, string>;
		tasksRunning?: boolean;
		tasksNote?: string;
		/** Lets Claude work through all open tasks of the post. */
		onRunTasks?: () => Promise<void>;
	} = $props();

	function categoryLabel(category: PostCommentCategory | null | undefined): string {
		if (category === 'grammatik') return 'Grammatik';
		if (category === 'zeichensetzung') return 'Zeichensetzung';
		return 'Rechtschreibung';
	}

	/** Quotes are cut at this length, so a longer passage cannot be replaced as a whole. */
	const MAX_QUOTE_CHARS = 280;

	function suggestionSource(comment: PostComment): string {
		const reply = comment.replies.findLast(
			(r) =>
				r.suggestion === comment.suggestion && (r.suggestion_url ?? null) === comment.suggestion_url
		);
		const author = reply ?? comment;
		const ai = reply ? reply.ai : comment.kind === 'spellcheck';
		return `Vorschlag von ${author.author_name}${ai ? ' (KI)' : author.via_connector ? ' (über Konnektor)' : ''}`;
	}

	/** Closing the field keeps a typed wording as the comment text if there is none yet. */
	function keepWording(text: string, wording: string, original: string): string {
		return text.trim() || wording === original ? text : wording;
	}

	let filter = $state<'open' | 'resolved'>('open');
	let draft = $state('');
	/** null while the field for a new wording is closed. */
	let suggestionDraft = $state<string | null>(null);
	let composerEl: HTMLTextAreaElement | undefined = $state();
	let listEl: HTMLDivElement | undefined = $state();

	let replyOpenFor = $state<string | null>(null);
	let replyDraft = $state('');
	let replySuggestion = $state<string | null>(null);
	let replyBusy = $state(false);
	let confirmDeleteFor = $state<string | null>(null);

	const taskCount = $derived(comments.filter((c) => openTask(c)).length);
	const openComments = $derived(comments.filter((c) => !c.resolved));
	const resolvedComments = $derived(comments.filter((c) => c.resolved));
	const visibleComments = $derived(filter === 'open' ? openComments : resolvedComments);

	function formatTime(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '';
		const now = new Date();
		const sameDay =
			d.getFullYear() === now.getFullYear() &&
			d.getMonth() === now.getMonth() &&
			d.getDate() === now.getDate();
		const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
		if (sameDay) return `Heute, ${time}`;
		return `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}, ${time}`;
	}

	async function handleCreateSubmit() {
		const clean = draft.trim();
		if ((!clean && !suggestionDraft?.trim()) || submitting) return;
		const ok = await onCreateComment(pendingQuote, clean, suggestionDraft ?? undefined);
		if (ok) {
			draft = '';
			suggestionDraft = null;
			filter = 'open';
		}
	}

	async function handleReplySubmit(commentId: string) {
		const clean = replyDraft.trim();
		if ((!clean && !replySuggestion?.trim()) || replyBusy) return;
		replyBusy = true;
		try {
			const ok = await onReplyComment(commentId, clean, replySuggestion ?? undefined);
			if (ok) closeReply();
		} finally {
			replyBusy = false;
		}
	}

	async function handleAskClaude(commentId: string) {
		const clean = replyDraft.trim();
		if (!clean || askingIds.includes(commentId) || !onAskClaude) return;
		const saved = await onAskClaude(commentId, clean);
		if (saved && replyOpenFor === commentId) closeReply();
	}

	function autofocus(node: HTMLElement) {
		node.focus();
	}

	function closeReply() {
		replyOpenFor = null;
		replyDraft = '';
		replySuggestion = null;
	}

	function openReply(commentId: string) {
		closeReply();
		replyOpenFor = commentId;
		confirmDeleteFor = null;
	}

	function dropSuggestion() {
		if (suggestionDraft === null) return;
		draft = keepWording(draft, suggestionDraft, suggestionQuote);
		suggestionDraft = null;
	}

	function toggleReplySuggestion(comment: PostComment) {
		const original = comment.suggestion ?? comment.quote;
		if (replySuggestion === null) {
			replySuggestion = original;
		} else {
			replyDraft = keepWording(replyDraft, replySuggestion, original);
			replySuggestion = null;
		}
	}

	let suggestionQuote = '';
	$effect(() => {
		const quote = pendingQuote;
		untrack(() => {
			// A rewritten wording survives marking the passage again.
			if (!quote) dropSuggestion();
			else if (suggestionDraft === suggestionQuote) suggestionDraft = quote;
		});
		suggestionQuote = quote;
	});

	$effect(() => {
		const nonce = composerFocusNonce;
		const quote = pendingQuote;
		if (nonce > 0 || quote) {
			void tick().then(() => composerEl?.focus());
		}
	});

	$effect(() => {
		const targetId = activeCommentId;
		if (!targetId) return;
		const found = comments.find((c) => c.id === targetId);
		if (found) {
			filter = found.resolved ? 'resolved' : 'open';
		}
		void tick().then(() => {
			if (!listEl) return;
			const escaped =
				typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
					? CSS.escape(targetId)
					: targetId.replace(/[^a-zA-Z0-9_-]/g, '');
			const card = listEl.querySelector<HTMLElement>(`[data-comment-card-id="${escaped}"]`);
			card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
		});
	});
</script>

{#snippet suggestionField(id: string, value: string, update: (next: string) => void, submit: () => void)}
	<label for={id} class="cm-suggestion-field-label">Neue Formulierung für die Stelle</label>
	<textarea
		{id}
		class="cm-textarea"
		rows="3"
		use:autofocus
		{value}
		oninput={(e) => update(e.currentTarget.value)}
		onkeydown={(e) => {
			if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
				e.preventDefault();
				submit();
			}
		}}
	></textarea>
{/snippet}

{#snippet linkAddress(url: string)}
	<span class="cm-link-address">
		Link: <a href={url} target="_blank" rel="noopener noreferrer">{url}<span class="sr-only"> (öffnet in neuem Tab)</span></a>
	</span>
{/snippet}

<aside class="comments-panel" aria-label="Redaktionskommentare">
	<header class="cm-head">
		<div class="cm-head-left">
			<h2 class="cm-title">Kommentare</h2>
			<span class="cm-internal-pill" title="Nur intern im CMS sichtbar">Intern</span>
		</div>
		<button
			type="button"
			class="cm-close"
			aria-label="Kommentare schließen"
			onclick={onClose}
		>
			<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
				<path
					d="M4 4l8 8M12 4l-8 8"
					stroke="currentColor"
					stroke-width="1.6"
					stroke-linecap="round"
				/>
			</svg>
		</button>
	</header>

	{#if errorNotice}
		<p class="cm-error">{errorNotice}</p>
	{/if}

	<div class="cm-tabs" role="tablist" aria-label="Kommentarfilter">
		<button
			type="button"
			role="tab"
			aria-selected={filter === 'open'}
			class="cm-tab"
			class:cm-tab--active={filter === 'open'}
			onclick={() => (filter = 'open')}
		>
			<span>Offen</span>
			<span class="cm-tab-count">{openComments.length}</span>
		</button>
		<button
			type="button"
			role="tab"
			aria-selected={filter === 'resolved'}
			class="cm-tab"
			class:cm-tab--active={filter === 'resolved'}
			onclick={() => (filter = 'resolved')}
		>
			<span>Erledigt</span>
			<span class="cm-tab-count">{resolvedComments.length}</span>
		</button>
	</div>

	{#if onRunSpellcheck}
		<div class="cm-ai-bar">
			<div class="cm-ai-meta">
				<span class="cm-ai-label">KI-Lektorat</span>
				<span class="cm-ai-sub">
					{#if spellcheckConfigured}
						Rechtschreibung &amp; Grammatik
					{:else}
						OPENROUTER_API_KEY fehlt
					{/if}
				</span>
			</div>
			<button
				type="button"
				class="cm-ai-btn"
				disabled={!spellcheckConfigured || !canRunSpellcheck || spellcheckRunning}
				title={spellcheckConfigured
					? `Beitrag auf Rechtschreibung & Grammatik prüfen (${spellcheckModel})`
					: 'OPENROUTER_API_KEY in der Server-Konfiguration setzen'}
				onclick={() => void onRunSpellcheck()}
			>
				{spellcheckRunning ? 'Prüft …' : 'Prüfen'}
			</button>
		</div>
	{/if}

	{#if onRunTasks && (taskCount > 0 || tasksNote)}
		<div class="cm-ai-bar">
			<div class="cm-ai-meta">
				<span class="cm-ai-label">KI-Aufträge</span>
				<span class="cm-ai-sub" role="status">
					{tasksNote ? `${tasksNote} · ` : ''}{taskCount} offen
				</span>
			</div>
			<button
				type="button"
				class="cm-ai-btn"
				aria-label="KI-Aufträge bearbeiten"
				title="Claude (KI) arbeitet alle offenen Aufträge nacheinander ab"
				disabled={tasksRunning || taskCount === 0}
				onclick={() => void onRunTasks()}
			>
				{tasksRunning ? 'Läuft …' : 'Bearbeiten'}
			</button>
		</div>
	{/if}

	<form
		class="cm-composer"
		onsubmit={(e) => {
			e.preventDefault();
			void handleCreateSubmit();
		}}
	>
		{#if pendingQuote}
			<div class="cm-quote-preview">
				<span class="cm-quote-preview-text" title={pendingQuote}>„{pendingQuote}“</span>
				<button
					type="button"
					class="cm-quote-clear"
					aria-label="Markierte Textstelle entfernen"
					onclick={onClearQuote}
				>
					×
				</button>
			</div>
		{/if}
		<label for="cm-new-body" class="sr-only">Neuer Kommentar</label>
		<textarea
			id="cm-new-body"
			bind:this={composerEl}
			class="cm-textarea"
			rows="3"
			bind:value={draft}
			placeholder={pendingQuote
				? suggestionDraft === null
					? 'Anmerkung zur markierten Stelle …'
					: 'Begründung (freiwillig) …'
				: 'Kommentar für die Redaktion …'}
			onkeydown={(e) => {
				if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
					e.preventDefault();
					void handleCreateSubmit();
				}
			}}
		></textarea>
		{#if suggestionDraft !== null}
			{@render suggestionField(
				'cm-new-suggestion',
				suggestionDraft,
				(next) => (suggestionDraft = next),
				() => void handleCreateSubmit()
			)}
		{/if}
		<div class="cm-composer-foot">
			{#if !pendingQuote}
				<span class="cm-shortcut"><kbd class="kbd">Strg</kbd> + <kbd class="kbd">Enter</kbd></span>
			{:else if pendingQuote.length < MAX_QUOTE_CHARS}
				<button
					type="button"
					class="cm-action-link"
					onclick={() => {
						if (suggestionDraft === null) suggestionDraft = pendingQuote;
						else dropSuggestion();
					}}
				>
					{suggestionDraft === null ? 'Text vorschlagen' : 'Ohne Vorschlag'}
				</button>
			{:else}
				<span class="cm-shortcut">Für einen Textvorschlag bitte eine kürzere Stelle markieren.</span>
			{/if}
			<button
				type="submit"
				class="cm-submit-btn"
				disabled={(!draft.trim() && !suggestionDraft?.trim()) || submitting}
			>
				{submitting ? 'Sendet …' : 'Kommentieren'}
			</button>
		</div>
	</form>

	<div class="cm-scroll" role="tabpanel" aria-label={filter === 'open' ? 'Offene Kommentare' : 'Erledigte Kommentare'} bind:this={listEl}>
		{#if visibleComments.length === 0}
			<div class="cm-empty">
				{#if filter === 'open'}
					<p class="cm-empty-title">Keine offenen Kommentare</p>
					<p class="cm-empty-hint">
						Markiere eine Textstelle im Editor und klicke auf „Kommentar“ (oder Strg+Alt+M), um
						direkt im Text Feedback zu hinterlassen.
					</p>
				{:else}
					<p class="cm-empty-title">Noch keine erledigten Kommentare</p>
				{/if}
			</div>
		{:else}
			<div class="cm-list">
				{#each visibleComments as comment (comment.id)}
					{@const firstReplaced = comment.replies.find((r) => r.suggestion)}
					<article
						class="cm-card"
						class:cm-card--spellcheck={comment.kind === 'spellcheck'}
						class:cm-card--active={comment.id === activeCommentId}
						class:cm-card--resolved={comment.resolved}
						data-comment-card-id={comment.id}
					>
						<div class="cm-card-head">
							<div class="cm-author">
								<span
									class="cm-author-dot"
									class:cm-author-dot--ai={comment.kind === 'spellcheck'}
									style={comment.kind === 'spellcheck'
										? undefined
										: `background-color: ${collabColorForHandle(comment.author_handle)};`}
									aria-hidden="true"
								></span>
								<span class="cm-author-name">{comment.author_name}</span>
								{#if comment.kind === 'spellcheck'}
									<span class="cm-category-pill">{categoryLabel(comment.category)}</span>
								{:else}
									<span class="cm-time">{formatTime(comment.created_at)}</span>
									{#if comment.via_connector}
										<span class="cm-time">über Konnektor</span>
									{/if}
								{/if}
								{#if askingIds.includes(comment.id)}
									<span class="cm-category-pill">Claude antwortet …</span>
								{:else if openTask(comment)}
									<span class="cm-category-pill">KI-Auftrag</span>
								{/if}
							</div>
							<div class="cm-card-icons">
								<button
									type="button"
									class="cm-icon-btn"
									class:cm-icon-btn--done={comment.resolved}
									title={comment.resolved ? 'Wieder öffnen' : 'Als erledigt markieren'}
									aria-label={comment.resolved ? 'Wieder öffnen' : 'Als erledigt markieren'}
									onclick={() => void onToggleResolve(comment.id, !comment.resolved)}
								>
									<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
										<path
											d="M3.5 8.5l3 3 6-6.5"
											stroke="currentColor"
											stroke-width="1.6"
											stroke-linecap="round"
											stroke-linejoin="round"
										/>
									</svg>
								</button>
								{#if confirmDeleteFor === comment.id}
									<button
										type="button"
										class="cm-del-confirm"
										onclick={() => {
											confirmDeleteFor = null;
											void onDeleteComment(comment.id);
										}}
									>
										Löschen
									</button>
									<button
										type="button"
										class="cm-del-cancel"
										onclick={() => (confirmDeleteFor = null)}
									>
										Abbrechen
									</button>
								{:else}
									<button
										type="button"
										class="cm-icon-btn cm-icon-btn--danger"
										title="Kommentar löschen"
										aria-label="Kommentar löschen"
										onclick={() => (confirmDeleteFor = comment.id)}
									>
										<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
											<path
												d="M4.5 4.5l7 7M11.5 4.5l-7 7"
												stroke="currentColor"
												stroke-width="1.5"
												stroke-linecap="round"
											/>
										</svg>
									</button>
								{/if}
							</div>
						</div>

						{#if comment.quote}
							<button
								type="button"
								class="cm-quote-btn"
								class:cm-quote-btn--spellcheck={comment.kind === 'spellcheck'}
								onclick={() => onJumpToQuote(comment.id)}
								title="Zur Textstelle im Editor springen"
							>
								<span class="cm-quote-text">„{comment.quote}“</span>
							</button>
						{/if}

						{#if comment.suggestion}
							{@const change = wordChange(comment.quote, comment.suggestion)}
							<div class="cm-suggestion">
								<span class="cm-suggestion-label">{suggestionSource(comment)}</span>
								<span class="cm-suggestion-text">
									{change.start}
									{#if change.removed}
										<del><span class="sr-only">Bisher: </span>{change.removed}</del>
									{/if}
									{#if change.added}
										<ins><span class="sr-only">Neu: </span>{change.added}</ins>
									{/if}
									{change.end}
								</span>
								{#if comment.suggestion_url}
									{@render linkAddress(comment.suggestion_url)}
								{/if}
							</div>
						{/if}

						{#if comment.body}
							<p class="cm-body">{comment.body}</p>
						{/if}
						{#if firstReplaced?.replaced_suggestion}
							<p class="cm-reply-body">
								Ursprünglicher Vorschlag: „{firstReplaced.replaced_suggestion}“
							</p>
							{#if firstReplaced.replaced_suggestion_url}
								{@render linkAddress(firstReplaced.replaced_suggestion_url)}
							{/if}
						{/if}

						{#if comment.resolved && comment.resolved_by}
							<p class="cm-resolved-meta">Erledigt von {comment.resolved_by}</p>
						{/if}

						{#if comment.replies.length > 0}
							<div class="cm-replies">
								{#each comment.replies as reply (reply.id)}
									<div class="cm-reply">
										<div class="cm-reply-head">
											<span
												class="cm-author-dot cm-author-dot--sm"
												style="background-color: {collabColorForHandle(reply.author_handle)};"
												aria-hidden="true"
											></span>
											<span class="cm-author-name">{reply.author_name}</span>
											{#if reply.ai}
												<span class="cm-category-pill">KI</span>
											{/if}
											<span class="cm-time">{formatTime(reply.created_at)}</span>
											{#if reply.via_connector}
												<span class="cm-time">über Konnektor</span>
											{/if}
										</div>
										{#if reply.body}
											<p class="cm-reply-body">{reply.body}</p>
										{/if}
										{#if reply.suggestion}
											<p class="cm-reply-body">Vorschlag: „{reply.suggestion}“</p>
											{#if reply.suggestion_url}
												{@render linkAddress(reply.suggestion_url)}
											{/if}
										{/if}
									</div>
								{/each}
							</div>
						{/if}

						{#if claudeErrors[comment.id] && openTask(comment)}
							<p class="cm-task-error">{claudeErrors[comment.id]}</p>
						{/if}

						{#if replyOpenFor === comment.id}
							{@const canSuggest = Boolean(comment.quote && !comment.resolved)}
							{@const canAskClaude = Boolean(onAskClaude && canSuggest && replySuggestion === null)}
							{@const asking = askingIds.includes(comment.id)}
							{@const busy = replyBusy || asking}
							<form
								class="cm-reply-form"
								class:cm-reply-form--wrap={canSuggest}
								onsubmit={(e) => {
									e.preventDefault();
									void handleReplySubmit(comment.id);
								}}
							>
								<label for="cm-reply-{comment.id}" class="sr-only">Antwort schreiben</label>
								<input
									id="cm-reply-{comment.id}"
									type="text"
									class="cm-reply-input"
									use:autofocus
									bind:value={replyDraft}
									placeholder={replySuggestion === null ? 'Antworten …' : 'Begründung (freiwillig) …'}
									disabled={busy}
									onkeydown={(e) => {
										if (e.key === 'Escape') {
											e.preventDefault();
											closeReply();
										}
									}}
								/>
								{#if replySuggestion !== null}
									{@render suggestionField(
										`cm-reply-suggestion-${comment.id}`,
										replySuggestion,
										(next) => (replySuggestion = next),
										() => void handleReplySubmit(comment.id)
									)}
								{/if}
								{#if canSuggest}
									<button
										type="button"
										class="cm-action-link cm-reply-suggest"
										disabled={busy}
										onclick={() => toggleReplySuggestion(comment)}
									>
										{replySuggestion === null ? 'Text vorschlagen' : 'Ohne Vorschlag'}
									</button>
								{/if}
								<button
									type="submit"
									class="cm-reply-send"
									disabled={(!replyDraft.trim() && !replySuggestion?.trim()) || busy}
								>
									Senden
								</button>
								{#if canAskClaude}
									<button
										type="button"
										class="cm-reply-send"
										disabled={!replyDraft.trim() || busy}
										title="Antwort speichern und Claude (KI) antworten lassen"
										onclick={() => void handleAskClaude(comment.id)}
									>
										{asking ? 'Claude antwortet …' : 'Claude fragen'}
									</button>
								{/if}
							</form>
						{:else}
							<div class="cm-card-foot">
								{#if comment.suggestion && !comment.resolved && onApplySuggestion}
									<button
										type="button"
										class="cm-apply-btn"
										disabled={applyingSuggestionId === comment.id}
										onclick={() => void onApplySuggestion(comment)}
									>
										{applyingSuggestionId === comment.id ? 'Übernimmt …' : 'Vorschlag übernehmen'}
									</button>
								{/if}
								<button
									type="button"
									class="cm-action-link"
									onclick={() => openReply(comment.id)}
								>
									Antworten
								</button>
							</div>
						{/if}
					</article>
				{/each}
			</div>
		{/if}
	</div>
</aside>

<style>
	.comments-panel {
		display: flex;
		flex-direction: column;
		min-height: 0;
		width: 320px;
		background-color: var(--bg-subtle);
		border-left: 1px solid var(--line-hairline);
	}

	.cm-head {
		flex: none;
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		border-bottom: 1px solid var(--line-hairline);
	}

	.cm-head-left {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	.cm-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.cm-internal-pill {
		font-size: 10.5px;
		font-weight: 500;
		color: var(--ink-muted);
		padding: 1px 6px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	.cm-close {
		width: 28px;
		height: 28px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--ink-muted);
		cursor: pointer;
		transition:
			background-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.cm-close:hover {
		background-color: var(--bg-raised);
		color: var(--ink-primary);
	}

	.cm-tabs {
		flex: none;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 4px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.cm-tab {
		height: 28px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-muted);
		cursor: pointer;
		transition:
			background-color 140ms var(--ease),
			color 140ms var(--ease),
			border-color 140ms var(--ease);
	}

	.cm-tab:hover {
		color: var(--ink-primary);
	}

	.cm-tab--active {
		background-color: var(--bg-page);
		border-color: var(--line-control);
		color: var(--ink-primary);
		font-weight: 600;
	}

	.cm-tab-count {
		font-variant-numeric: tabular-nums;
		font-size: 11px;
		color: var(--ink-muted);
	}

	.cm-ai-bar {
		flex: none;
		padding: 10px 12px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.cm-ai-meta {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.cm-ai-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-primary);
		line-height: 1.25;
	}

	.cm-ai-sub {
		font-size: 11px;
		color: var(--ink-muted);
		line-height: 1.3;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.cm-ai-btn {
		flex: none;
		height: 28px;
		padding: 0 11px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
		transition:
			border-color 140ms var(--ease),
			color 140ms var(--ease),
			background-color 140ms var(--ease);
	}

	.cm-ai-btn:hover:not(:disabled) {
		border-color: var(--accent);
		color: var(--accent);
	}

	.cm-ai-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.cm-composer {
		flex: none;
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	.cm-quote-preview {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 10px;
		border: 1px solid var(--accent);
		border-radius: var(--radius-sm);
		background-color: var(--accent-soft);
	}

	.cm-quote-preview-text {
		font-size: 12px;
		line-height: 1.4;
		color: var(--ink-primary);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.cm-quote-clear {
		flex: none;
		width: 18px;
		height: 18px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--ink-muted);
		font-size: 14px;
		line-height: 1;
		cursor: pointer;
	}

	.cm-quote-clear:hover {
		color: var(--ink-primary);
		background-color: var(--bg-subtle);
	}

	.cm-textarea {
		width: 100%;
		padding: 8px 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		font-family: var(--font-display);
		font-size: 13px;
		line-height: 1.48;
		color: var(--ink-primary);
		resize: vertical;
		min-height: 68px;
		max-height: 160px;
	}

	.cm-textarea::placeholder {
		color: var(--ink-muted);
	}

	.cm-textarea:focus {
		outline: none;
		border-color: var(--accent);
		background-color: var(--bg-page);
	}

	.cm-composer-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.cm-shortcut {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 11px;
		color: var(--ink-muted);
	}

	.cm-submit-btn {
		height: 28px;
		padding: 0 12px;
		border: 0;
		border-radius: var(--radius-sm);
		background-color: var(--accent);
		color: var(--on-accent);
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
		transition: opacity 140ms var(--ease);
	}

	.cm-submit-btn:hover:not(:disabled) {
		opacity: 0.92;
	}

	.cm-submit-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.cm-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		scrollbar-width: thin;
		scrollbar-color: var(--line-hairline) transparent;
	}

	.cm-empty {
		padding: 28px 18px;
		text-align: left;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.cm-empty-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.cm-empty-hint {
		font-size: 12px;
		line-height: 1.5;
		color: var(--ink-muted);
	}

	.cm-list {
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.cm-card {
		padding: 12px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		display: flex;
		flex-direction: column;
		gap: 8px;
		transition:
			border-color 140ms var(--ease),
			box-shadow 140ms var(--ease);
	}

	.cm-card--active {
		border-color: var(--status-draft);
		background-color: var(--bg-page);
	}

	.cm-card--spellcheck.cm-card--active {
		border-color: var(--status-danger);
	}

	.cm-card--resolved {
		opacity: 0.86;
	}

	.cm-card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
	}

	.cm-author {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}

	.cm-author-dot {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
	}

	.cm-author-dot--ai {
		background-color: var(--status-danger);
	}

	.cm-category-pill {
		flex: none;
		font-size: 10.5px;
		font-weight: 500;
		color: var(--ink-secondary);
		padding: 1px 6px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.cm-author-dot--sm {
		width: 6px;
		height: 6px;
	}

	.cm-author-name {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.cm-time {
		flex: none;
		font-size: 11px;
		color: var(--ink-muted);
		font-variant-numeric: tabular-nums;
	}

	.cm-card-icons {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}

	.cm-icon-btn {
		width: 24px;
		height: 24px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.cm-icon-btn:hover {
		background-color: var(--bg-subtle);
		color: var(--ink-primary);
	}

	.cm-icon-btn--done {
		color: var(--status-live);
	}

	.cm-icon-btn--danger:hover {
		color: var(--status-danger);
	}

	.cm-del-confirm,
	.cm-del-cancel {
		height: 24px;
		padding: 0 8px;
		border-radius: var(--radius-xs);
		font-size: 11px;
		font-weight: 500;
		cursor: pointer;
	}

	.cm-del-confirm {
		border: 1px solid var(--status-danger);
		background-color: var(--status-danger);
		color: var(--on-danger);
	}

	.cm-del-cancel {
		border: 1px solid var(--line-control);
		background-color: var(--bg-page);
		color: var(--ink-secondary);
	}

	.cm-quote-btn {
		width: 100%;
		padding: 6px 10px;
		border: 1px solid var(--comment-border);
		border-radius: var(--radius-sm);
		background-color: var(--comment-bg);
		text-align: left;
		cursor: pointer;
		transition:
			background-color 140ms var(--ease),
			border-color 140ms var(--ease);
	}

	.cm-quote-btn:hover {
		background-color: var(--comment-bg-hover);
		border-color: var(--status-draft);
	}

	.cm-quote-btn--spellcheck {
		border-color: color-mix(in srgb, var(--status-danger) 35%, transparent);
		background-color: var(--danger-soft);
	}

	.cm-quote-btn--spellcheck:hover {
		border-color: var(--status-danger);
		background-color: color-mix(in srgb, var(--status-danger) 14%, transparent);
	}

	.cm-suggestion {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 6px 10px;
		border: 1px solid color-mix(in srgb, var(--status-live) 35%, transparent);
		border-radius: var(--radius-sm);
		background-color: color-mix(in srgb, var(--status-live) 7%, var(--bg-page));
	}

	.cm-suggestion-label {
		font-size: 10.5px;
		font-weight: 600;
		color: var(--status-live);
		line-height: 1.25;
	}

	.cm-suggestion-text {
		font-size: 12px;
		line-height: 1.4;
		color: var(--ink-primary);
		word-break: break-word;
	}

	.cm-suggestion-text del {
		color: var(--ink-secondary);
	}

	.cm-suggestion-text ins {
		font-weight: 600;
		text-underline-offset: 2px;
	}

	.cm-link-address {
		font-size: 12px;
		line-height: 1.4;
		color: var(--ink-secondary);
		overflow-wrap: anywhere;
	}

	.cm-link-address a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.cm-quote-text {
		font-size: 12px;
		line-height: 1.4;
		color: var(--ink-secondary);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.cm-body {
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--ink-primary);
		white-space: pre-wrap;
		word-break: break-word;
	}

	.cm-resolved-meta {
		font-size: 11px;
		color: var(--ink-muted);
	}

	.cm-replies {
		padding-left: 10px;
		border-left: 1px solid var(--line-hairline);
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-top: 2px;
	}

	.cm-reply {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.cm-reply-head {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 5px;
	}

	.cm-reply-body {
		font-size: 12px;
		line-height: 1.45;
		color: var(--ink-secondary);
		white-space: pre-wrap;
		word-break: break-word;
	}

	.cm-card-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding-top: 2px;
	}

	.cm-apply-btn {
		height: 26px;
		padding: 0 10px;
		border: 1px solid var(--accent);
		border-radius: var(--radius-sm);
		background-color: var(--accent-soft);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--accent);
		cursor: pointer;
		transition:
			background-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.cm-apply-btn:hover:not(:disabled) {
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.cm-apply-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.cm-action-link {
		padding: 0;
		border: 0;
		background: transparent;
		font-size: 11.5px;
		font-weight: 500;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.cm-action-link:hover {
		color: var(--accent);
	}

	.cm-reply-form {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: 2px;
	}

	.cm-reply-form--wrap {
		flex-wrap: wrap;
	}

	.cm-reply-form--wrap .cm-reply-input {
		flex-basis: 100%;
	}

	.cm-reply-suggest {
		margin-right: auto;
	}

	.cm-suggestion-field-label {
		font-size: 11.5px;
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.cm-task-error {
		font-size: 12px;
		line-height: 1.45;
		color: var(--status-danger);
	}

	.cm-error {
		display: none;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line-hairline);
		font-size: 12px;
		line-height: 1.45;
		color: var(--status-danger);
	}

	.cm-reply-input {
		flex: 1;
		min-width: 0;
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		font-family: var(--font-display);
		font-size: 12px;
		color: var(--ink-primary);
	}

	.cm-reply-input:focus {
		outline: none;
		border-color: var(--accent);
		background-color: var(--bg-page);
	}

	.cm-reply-send {
		flex: none;
		height: 28px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.cm-reply-send:hover:not(:disabled) {
		border-color: var(--accent);
		color: var(--accent);
	}

	.cm-reply-send:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.cm-close:focus-visible,
	.cm-tab:focus-visible,
	.cm-ai-btn:focus-visible,
	.cm-apply-btn:focus-visible,
	.cm-submit-btn:focus-visible,
	.cm-icon-btn:focus-visible,
	.cm-quote-btn:focus-visible,
	.cm-action-link:focus-visible,
	.cm-reply-send:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 1180px) {
		.comments-panel {
			position: fixed;
			top: 0;
			right: 0;
			bottom: 0;
			z-index: 46;
			width: min(340px, 90vw);
			box-shadow: var(--shadow-popover);
		}

		.cm-error {
			display: block;
		}
	}
</style>
