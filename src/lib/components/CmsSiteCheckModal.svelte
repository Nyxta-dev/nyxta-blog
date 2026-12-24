<script lang="ts">
	import { onMount } from 'svelte';
	import { SECTION_CONFIGS, statusLabel } from '#lib/contentModel';
	import type { Post } from '#lib/server/db';
	import {
		fieldLabel,
		isSuggestable,
		type ExternalLinkCheckResult,
		type SiteCheckFinding,
		type SiteCheckPost,
		type SiteCheckResult,
		type SiteCheckScopeChoice
	} from '#lib/siteCheck';
	import CmsDialog from './CmsDialog.svelte';

	let {
		initialScope,
		currentPost,
		canSuggest,
		onOpenPost,
		onClose
	}: {
		initialScope: SiteCheckScopeChoice;
		currentPost: Post | null;
		canSuggest: boolean;
		onOpenPost: (postId: number, field?: string) => void;
		onClose: () => void;
	} = $props();

	// svelte-ignore state_referenced_locally
	let scope = $state(initialScope);
	let result = $state.raw<SiteCheckResult | null>(null);
	let links = $state.raw<ExternalLinkCheckResult | null>(null);
	let running = $state<'check' | 'links' | null>(null);
	let errorMsg = $state('');
	let dialog: CmsDialog;

	const linksAllowed = $derived(scope !== 'post' || currentPost?.status === 'published');

	const count = (posts: SiteCheckPost[], severity: SiteCheckFinding['severity']) =>
		posts.reduce((sum, p) => sum + p.findings.filter((f) => f.severity === severity).length, 0);
	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

	function summary(checked: string, posts: SiteCheckPost[]): string {
		const errors = count(posts, 'error');
		const hints = count(posts, 'hint');
		if (errors + hints === 0) return `${checked} geprüft. Keine Befunde, alles in Ordnung.`;
		return `${checked} geprüft: ${errors} Fehler, ${plural(hints, 'Hinweis', 'Hinweise')}.`;
	}

	const versionLabel = (post: SiteCheckPost) => {
		if (post.checked_version === 'draft') return `${statusLabel(post.status)} geprüft`;
		return post.checked_version === 'live' ? 'Live-Version geprüft' : 'Änderungsentwurf geprüft';
	};

	async function load<T>(kind: 'check' | 'links', url: string, init?: RequestInit): Promise<T | null> {
		running = kind;
		errorMsg = '';
		try {
			const res = await fetch(url, init);
			const data = (await res.json().catch(() => ({}))) as { message?: string };
			if (!res.ok) throw new Error(data.message || 'Die Prüfung ist fehlgeschlagen.');
			return data as T;
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Die Prüfung ist fehlgeschlagen.';
			return null;
		} finally {
			running = null;
		}
	}

	async function runCheck() {
		links = null;
		const query =
			scope === 'post' ? `?post=${currentPost?.id}` : scope === 'published' ? '?published=1' : '';
		result = await load<SiteCheckResult>('check', `/api/site-check${query}`);
	}

	async function runLinkCheck() {
		links = await load<ExternalLinkCheckResult>('links', '/api/site-check/external-links', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(scope === 'post' ? { postId: currentPost?.id } : {})
		});
	}

	function changeScope(next: SiteCheckScopeChoice) {
		scope = next;
		result = null;
		links = null;
		errorMsg = '';
	}

	onMount(() => {
		if (initialScope === 'post') void runCheck();
	});

	function openPost(postId: number, field?: string) {
		dialog.close();
		onOpenPost(postId, field);
	}
</script>

{#snippet findingList(post: SiteCheckPost, severity: SiteCheckFinding['severity'], title: string)}
	{@const findings = post.findings.filter((f) => f.severity === severity)}
	{#if findings.length > 0}
		<h4 class="group-title" class:group-title--error={severity === 'error'}>{title}</h4>
		<ul class="findings">
			{#each findings as finding (`${finding.field}\n${finding.problem}`)}
				<li>
					<button type="button" class="finding" onclick={() => openPost(post.id, finding.field)}>
						<span class="finding-field">{fieldLabel(finding.field)}</span>
						<span class="finding-text">
							{finding.problem}
							<span class="finding-rule">Regel: {finding.rule}</span>
							{#if canSuggest && isSuggestable(finding.field)}
								<span class="finding-suggest">Öffnen und Vorschläge holen</span>
							{/if}
						</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

{#snippet postList(posts: SiteCheckPost[])}
	{#each posts.filter((p) => p.findings.length > 0) as post (post.id)}
		<section class="post" aria-label={post.title}>
			<h3 class="post-title">
				<button type="button" onclick={() => openPost(post.id)}>{post.title}</button>
			</h3>
			<p class="post-meta">{SECTION_CONFIGS[post.type].singular} · {versionLabel(post)}</p>
			{@render findingList(post, 'error', 'Fehler')}
			{@render findingList(post, 'hint', 'Hinweise')}
		</section>
	{/each}
{/snippet}

<CmsDialog bind:this={dialog} title="Website prüfen" {onClose}>
	<div class="site-check">
		<p class="desc">
			Vergleicht die Inhalte mit den gemeinsamen Regeln und ändert nichts. Fehler stören Leser oder
			betreffen Pflichtfelder, Hinweise sind Verbesserungen.
		</p>

		<form
			class="check-form"
			onsubmit={(e) => {
				e.preventDefault();
				void runCheck();
			}}
		>
			<fieldset disabled={running !== null}>
				<legend class="sr-only">Was geprüft wird</legend>
				<label>
					<input type="radio" name="scope" checked={scope === 'all'} onchange={() => changeScope('all')} />
					Alle Inhalte
				</label>
				<label>
					<input
						type="radio"
						name="scope"
						checked={scope === 'published'}
						onchange={() => changeScope('published')}
					/>
					Nur veröffentlichte
				</label>
				{#if currentPost}
					<label>
						<input
							type="radio"
							name="scope"
							checked={scope === 'post'}
							onchange={() => changeScope('post')}
						/>
						Nur den geöffneten Beitrag
					</label>
				{/if}
			</fieldset>
			<button
				type="submit"
				class="btn btn--primary btn--sm"
				data-initial-focus
				disabled={running !== null}
			>
				{running === 'check' ? 'Prüft …' : 'Prüfung starten'}
			</button>
		</form>

		{#if errorMsg}
			<p class="problem" role="alert">{errorMsg}</p>
		{/if}

		<p class="summary" role="status">
			{#if result}
				{summary(
					scope === 'post'
						? `„${result.posts[0]?.title ?? ''}“`
						: plural(result.checked_posts, 'Inhalt', 'Inhalte'),
					result.posts
				)}
				{#if scope === 'post' && result.posts[0]}{versionLabel(result.posts[0])}.{/if}
			{/if}
		</p>
		{#if result}{@render postList(result.posts)}{/if}

		<section class="links" aria-labelledby="external-links-title">
			<h3 id="external-links-title" class="links-title">Externe Links</h3>
			<p class="desc">
				Ruft fremde Adressen vom Server aus ab, nur aus veröffentlichten Beiträgen. Das dauert bis zu
				45 Sekunden. „Nicht prüfbar“ heißt nicht, dass ein Link tot ist.
			</p>
			<div>
				<button
					type="button"
					class="btn btn--secondary btn--sm"
					disabled={running !== null || !linksAllowed}
					onclick={() => void runLinkCheck()}
				>
					{running === 'links' ? 'Ruft Adressen ab …' : 'Externe Links prüfen'}
				</button>
			</div>
			{#if !linksAllowed}
				<p class="desc">Der geöffnete Beitrag ist nicht veröffentlicht.</p>
			{/if}
			<p class="summary" role="status">
				{#if links}
					{links.checked_links === 0
						? 'Keine externen Links gefunden.'
						: summary(plural(links.checked_links, 'Adresse', 'Adressen'), links.posts)}
				{/if}
			</p>
			{#if links}{@render postList(links.posts)}{/if}
		</section>
	</div>
</CmsDialog>

<style>
	.site-check {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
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

	.check-form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}

	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-4);
		margin: 0;
		padding: 0;
		border: 0;
		font-size: 13px;
		color: var(--ink-secondary);
	}

	fieldset input {
		accent-color: var(--accent);
	}

	.btn--sm {
		height: 34px;
		padding: 0 12px;
		font-size: 12.5px;
	}

	.summary {
		font-size: 13.5px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.summary:empty {
		display: none;
	}

	.post {
		padding-top: var(--space-4);
		border-top: 1px solid var(--line-hairline);
	}

	.post-title button {
		padding: 0;
		border: 0;
		background: transparent;
		font: inherit;
		font-size: 14.5px;
		font-weight: 600;
		text-align: left;
		overflow-wrap: anywhere;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.post-title button:hover {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.post-meta {
		margin-top: 2px;
		font-size: 12px;
		color: var(--ink-muted);
	}

	.group-title {
		margin: var(--space-3) 0 4px;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--status-draft);
	}

	.group-title--error {
		color: var(--status-danger);
	}

	.findings {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.finding {
		display: grid;
		grid-template-columns: 128px minmax(0, 1fr);
		gap: var(--space-3);
		width: 100%;
		padding: 8px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		font: inherit;
		font-size: 13px;
		line-height: 1.5;
		text-align: left;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.finding:hover {
		background-color: var(--bg-subtle);
	}

	.finding-field {
		font-weight: 500;
	}

	.finding-text {
		overflow-wrap: anywhere;
	}

	.finding-rule,
	.finding-suggest {
		display: block;
		font-size: 12px;
		color: var(--ink-muted);
	}

	.finding-suggest {
		color: var(--accent);
	}

	.links {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding-top: var(--space-4);
		border-top: 1px solid var(--line-strong);
	}

	.links-title {
		font-size: 14px;
		font-weight: 600;
	}

	@media (max-width: 560px) {
		.finding {
			grid-template-columns: minmax(0, 1fr);
			gap: 2px;
		}
	}
</style>
