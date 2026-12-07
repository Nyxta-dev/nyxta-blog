<script lang="ts">
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import { formatGermanDate, formatIssueNumber } from '#lib/slug';
	import { SECTION_CONFIGS } from '#lib/contentModel';

	let { data } = $props();

	const hasAnyFilter = $derived(
		Boolean(
			data.activeQuery ||
				data.activeType ||
				data.activeTopic ||
				data.activeFolder ||
				data.activeTag ||
				data.activeMitre
		)
	);
</script>

<SeoMeta
	title="Suche & Filter — nyxta.dev"
	description="Volltextsuche und kombinierbare Filter über alle Inhalte auf nyxta.dev nach Typ, Thema, Ordner, Tag und MITRE ATT&CK."
	path="/suche"
/>

<div class="wrap search-shell">
	<header class="search-head">
		<h1>Suche &amp; Filter</h1>
		<p class="search-desc">
			Durchsuche alle veröffentlichten Inhalte nach Volltext, Inhaltstyp, Thema, Ordner, Tag und
			MITRE-ATT&amp;CK-Technik. Alle Filter sind frei kombinierbar und direkt über die URL teilbar.
		</p>
	</header>

	<form class="search-form" method="GET" action="/suche" role="search" aria-label="Bibliothek durchsuchen">
		<div class="search-field search-field--wide">
			<label for="s-q">Suchbegriff</label>
			<input
				id="s-q"
				type="search"
				name="q"
				value={data.activeQuery}
				placeholder="z. B. CrowdSec, T1059, Sysmon, Incident Response …"
			/>
		</div>

		<div class="search-field">
			<label for="s-type">Inhaltstyp</label>
			<select id="s-type" name="type">
				<option value="">Alle Typen ({data.totalPublished})</option>
				{#each data.typeCounts as tc (tc.type)}
					<option value={tc.type} selected={data.activeType === tc.type}>
						{tc.label} ({tc.count})
					</option>
				{/each}
			</select>
		</div>

		<div class="search-field">
			<label for="s-topic">Thema</label>
			<select id="s-topic" name="topic">
				<option value="">Alle Themen</option>
				{#each data.topics as t (t.topic)}
					<option value={t.topic} selected={data.activeTopic.toLowerCase() === t.topic.toLowerCase()}>
						{t.topic} ({t.count})
					</option>
				{/each}
			</select>
		</div>

		<div class="search-field">
			<label for="s-folder">Ordner</label>
			<select id="s-folder" name="folder">
				<option value="">Alle Ordner</option>
				{#each data.folderOptions as f (f.value)}
					<option value={f.value} selected={data.activeFolder.toLowerCase() === f.value.toLowerCase()}>
						{f.label} ({f.count})
					</option>
				{/each}
			</select>
		</div>

		<div class="search-field">
			<label for="s-tag">Tag</label>
			<select id="s-tag" name="tag">
				<option value="">Alle Tags</option>
				{#each data.tags as tg (tg.tag)}
					<option value={tg.tag} selected={data.activeTag.toLowerCase() === tg.tag.toLowerCase()}>
						{tg.tag} ({tg.count})
					</option>
				{/each}
			</select>
		</div>

		<div class="search-field">
			<label for="s-mitre">MITRE ATT&amp;CK</label>
			<input
				id="s-mitre"
				type="text"
				name="mitre"
				value={data.activeMitre}
				list="search-mitre-list"
				placeholder="z. B. T1059"
			/>
			<datalist id="search-mitre-list">
				{#each data.mitreTechniques as m (m.technique)}
					<option value={m.technique}>{m.technique} ({m.count})</option>
				{/each}
			</datalist>
		</div>

		<div class="search-actions">
			<button type="submit" class="btn btn--primary">Suchen</button>
			{#if hasAnyFilter}
				<a href="/suche" class="btn btn--secondary">Filter zurücksetzen</a>
			{/if}
		</div>
	</form>

	<div class="results-bar" role="status" aria-live="polite">
		<span class="mono results-count">
			{data.items.length}
			{data.items.length === 1 ? 'Treffer' : 'Treffer'}
			{#if hasAnyFilter}
				(von {data.totalPublished} veröffentlichten Inhalten)
			{/if}
		</span>
		{#if hasAnyFilter}
			<div class="active-chips">
				{#if data.activeType}
					<span class="active-chip">Typ: {SECTION_CONFIGS[data.activeType].label}</span>
				{/if}
				{#if data.activeTopic}
					<span class="active-chip">Thema: {data.activeTopic}</span>
				{/if}
				{#if data.activeFolder}
					<span class="active-chip">Ordner: {data.activeFolder}</span>
				{/if}
				{#if data.activeTag}
					<span class="active-chip">Tag: {data.activeTag}</span>
				{/if}
				{#if data.activeMitre}
					<span class="active-chip mono">MITRE: {data.activeMitre}</span>
				{/if}
				{#if data.activeQuery}
					<span class="active-chip">Suche: „{data.activeQuery}“</span>
				{/if}
			</div>
		{/if}
	</div>

	{#if data.items.length === 0}
		<div class="empty-state">
			<h2>Keine passenden Inhalte gefunden</h2>
			<p>
				Versuche einen anderen Suchbegriff oder entferne einzelne Filter, um mehr Ergebnisse zu sehen.
			</p>
			<a href="/suche" class="btn btn--secondary">Alle Filter zurücksetzen</a>
		</div>
	{:else}
		<ol class="result-list">
			{#each data.items as item (item.id)}
				<li class="result-row">
					<div class="result-gutter mono">
						{item.type === 'beitrag' ? formatIssueNumber(item.issue_number) : item.sectionLabel}
					</div>
					<div class="result-body">
						<h2 class="result-title">
							<a href={item.url}>{item.title}</a>
						</h2>
						{#if item.type === 'glossar' && item.meta?.short}
							<p class="result-excerpt">{item.meta.short}</p>
						{:else if item.excerpt}
							<p class="result-excerpt">{item.excerpt}</p>
						{/if}
						<div class="result-meta">
							<a href={SECTION_CONFIGS[item.type].path} class="type-badge mono">
								{item.sectionLabel}
							</a>
							<a href="/suche?topic={encodeURIComponent(item.topic)}" class="topic-tag">
								{item.topic}
							</a>
							{#if item.folderLabel}
								<span class="meta-folder">{item.folderLabel}</span>
							{/if}
							{#each item.meta?.mitre_attack ?? [] as tech (tech)}
								<a href="/suche?mitre={encodeURIComponent(tech)}" class="mitre-chip mono">
									{tech}
								</a>
							{/each}
							{#each item.tags ?? [] as tag (tag)}
								<a href="/suche?tag={encodeURIComponent(tag)}" class="label-chip">{tag}</a>
							{/each}
							<time class="mono" datetime={item.published_at || ''}>
								{formatGermanDate(item.published_at)}
							</time>
							<span>{item.readingMinutes} Min.</span>
						</div>
					</div>
				</li>
			{/each}
		</ol>
	{/if}
</div>

<style>
	.search-shell {
		padding-top: var(--space-10);
		padding-bottom: 80px;
	}

	.search-head {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding-bottom: var(--space-6);
		border-bottom: 1px solid var(--line-strong);
	}

	.search-head h1 {
		font-size: clamp(28px, 3vw, 38px);
		font-weight: 600;
		letter-spacing: -0.025em;
	}

	.search-desc {
		font-size: 15.5px;
		line-height: 1.6;
		color: var(--ink-secondary);
		max-width: 68ch;
	}

	.search-form {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
		gap: var(--space-3);
		align-items: end;
		padding: var(--space-6) 0;
		border-bottom: 1px solid var(--line-hairline);
	}

	.search-field {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.search-field--wide {
		grid-column: span 2;
	}

	.search-field label {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-muted);
	}

	.search-field input,
	.search-field select {
		height: 36px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.search-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.results-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-4) 0;
		border-bottom: 1px solid var(--line-hairline);
	}

	.results-count {
		font-size: 13px;
		color: var(--ink-muted);
	}

	.active-chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.active-chip {
		padding: 2px 8px;
		border: 1px solid var(--accent);
		border-radius: var(--radius-xs);
		background-color: var(--accent-soft);
		font-size: 12px;
		color: var(--accent);
	}

	.empty-state {
		margin-top: var(--space-8);
		padding: var(--space-8);
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-3);
		max-width: 60ch;
	}

	.result-list {
		list-style: none;
		padding: 0;
	}

	.result-row {
		display: grid;
		grid-template-columns: 96px minmax(0, 1fr);
		gap: var(--space-5);
		padding: 22px 0;
		border-bottom: 1px solid var(--line-hairline);
	}

	.result-gutter {
		padding-top: 4px;
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
	}

	.result-body {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.result-title {
		font-size: 19px;
		font-weight: 600;
		line-height: 1.28;
	}

	.result-title a:hover {
		color: var(--accent);
	}

	.result-excerpt {
		font-size: 14.5px;
		line-height: 1.58;
		color: var(--ink-secondary);
		max-width: 68ch;
	}

	.result-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		color: var(--ink-muted);
	}

	.type-badge {
		padding: 1px 7px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-xs);
		color: var(--ink-primary);
		font-size: 11px;
	}

	.mitre-chip {
		padding: 1px 7px;
		border: 1px solid var(--accent);
		border-radius: var(--radius-xs);
		background-color: var(--accent-soft);
		color: var(--accent);
		font-size: 11px;
	}

	.label-chip {
		padding: 1px 7px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-xs);
		background-color: var(--bg-subtle);
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--ink-secondary);
	}

	@media (max-width: 720px) {
		.search-field--wide {
			grid-column: span 1;
		}
		.result-row {
			grid-template-columns: 1fr;
			gap: var(--space-2);
		}
	}
</style>
