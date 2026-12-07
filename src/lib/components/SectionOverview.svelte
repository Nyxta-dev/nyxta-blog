<script lang="ts">
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import { formatGermanDate, formatIssueNumber } from '#lib/slug';
	import {
		CONTENT_TYPES,
		SECTION_CONFIGS,
		mitreAttackUrl,
		type LicenseInfo,
		type SectionConfig
	} from '#lib/contentModel';
	import type { MitreCount, Post, TagCount, TopicCount } from '#lib/server/db';
	import type { PublicSession } from '#lib/server/auth';
	import type { FolderFilterOption } from '#lib/server/contentPage';

	interface EnrichedItem extends Post {
		url: string;
		folderLabel: string;
		readingMinutes: number;
		licenseInfo: LicenseInfo;
	}

	let {
		section,
		items,
		totalInSection,
		activeTopic,
		activeFolder,
		activeTag,
		activeMitre,
		activeQuery,
		topics,
		tags,
		mitreTechniques,
		folderOptions,
		session
	}: {
		section: SectionConfig;
		items: EnrichedItem[];
		totalInSection: number;
		activeTopic: string;
		activeFolder: string;
		activeTag: string;
		activeMitre: string;
		activeQuery: string;
		topics: TopicCount[];
		tags: TagCount[];
		mitreTechniques: MitreCount[];
		folderOptions: FolderFilterOption[];
		session: PublicSession | null;
	} = $props();

	const hasActiveFilter = $derived(
		Boolean(activeTopic || activeFolder || activeTag || activeMitre || activeQuery)
	);
	const showMitreFilter = $derived(
		section.type === 'use-case' || section.type === 'regel' || mitreTechniques.length > 0
	);
</script>

<SeoMeta
	title={`${section.label} — nyxta.dev`}
	description={section.description}
	path={section.path}
/>

<svelte:head>
	<link rel="alternate" type="text/markdown" href="/llms.txt" />
</svelte:head>

<div class="wrap section-shell">
	<nav class="section-tabs" aria-label="Bibliotheksbereiche">
		{#each CONTENT_TYPES as t (t)}
			{@const cfg = SECTION_CONFIGS[t]}
			<a
				href={cfg.path}
				class="section-tab"
				class:section-tab--active={cfg.type === section.type}
				aria-current={cfg.type === section.type ? 'page' : undefined}
			>
				{cfg.label}
			</a>
		{/each}
		<a href="/suche" class="section-tab section-tab--search">Gesamtsuche</a>
	</nav>

	<header class="section-head">
		<div class="section-head-main">
			<h1 class="section-title">{section.label}</h1>
			<p class="section-desc">{section.description}</p>
		</div>
		<div class="section-count mono">
			{items.length}
			{#if hasActiveFilter}
				von {totalInSection}
			{/if}
			{items.length === 1 ? section.singular : section.label}
		</div>
	</header>

	<form class="filter-bar" method="GET" action={section.path} aria-label="Inhalte filtern">
		<div class="filter-field">
			<label for="f-q">Stichwort</label>
			<input
				id="f-q"
				type="search"
				name="q"
				value={activeQuery}
				placeholder="Titel, Begriff, MITRE …"
			/>
		</div>

		<div class="filter-field">
			<label for="f-topic">Thema</label>
			<select id="f-topic" name="topic">
				<option value="">Alle Themen</option>
				{#each topics as t (t.topic)}
					<option value={t.topic} selected={activeTopic.toLowerCase() === t.topic.toLowerCase()}>
						{t.topic} ({t.count})
					</option>
				{/each}
			</select>
		</div>

		{#if folderOptions.length > 0}
			<div class="filter-field">
				<label for="f-folder">Ordner</label>
				<select id="f-folder" name="folder">
					<option value="">Alle Ordner</option>
					{#each folderOptions as f (f.value)}
						<option value={f.value} selected={activeFolder.toLowerCase() === f.value.toLowerCase()}>
							{f.label} ({f.count})
						</option>
					{/each}
				</select>
			</div>
		{/if}

		{#if tags.length > 0}
			<div class="filter-field">
				<label for="f-tag">Tag</label>
				<select id="f-tag" name="tag">
					<option value="">Alle Tags</option>
					{#each tags as tg (tg.tag)}
						<option value={tg.tag} selected={activeTag.toLowerCase() === tg.tag.toLowerCase()}>
							{tg.tag} ({tg.count})
						</option>
					{/each}
				</select>
			</div>
		{/if}

		{#if showMitreFilter}
			<div class="filter-field">
				<label for="f-mitre">MITRE ATT&amp;CK</label>
				<input
					id="f-mitre"
					type="text"
					name="mitre"
					value={activeMitre}
					list="section-mitre-list"
					placeholder="z. B. T1059"
				/>
				<datalist id="section-mitre-list">
					{#each mitreTechniques as m (m.technique)}
						<option value={m.technique}>{m.technique} ({m.count})</option>
					{/each}
				</datalist>
			</div>
		{/if}

		<div class="filter-actions">
			<button type="submit" class="btn btn--primary">Filtern</button>
			{#if hasActiveFilter}
				<a href={section.path} class="btn btn--secondary">Zurücksetzen</a>
			{/if}
		</div>
	</form>

	{#if items.length === 0}
		<div class="empty-state">
			<h2>
				{hasActiveFilter ? `Keine Treffer in ${section.label}` : section.emptyHeadline}
			</h2>
			<p>
				{hasActiveFilter
					? 'Für diese Filterkombination liegt aktuell kein veröffentlichter Inhalt vor.'
					: section.emptyText}
			</p>
			<div class="empty-actions">
				{#if hasActiveFilter}
					<a href={section.path} class="btn btn--primary">Alle {section.label} zeigen</a>
				{:else}
					<a href="/" class="btn btn--secondary">Zur Startseite</a>
				{/if}
				{#if session}
					<a href="/cms" class="btn btn--secondary">Im CMS anlegen</a>
				{/if}
			</div>
		</div>
	{:else}
		<ol class="item-list">
			{#each items as item (item.id)}
				<li class="item-row">
					<div class="item-gutter mono">
						{#if item.type === 'beitrag'}
							{formatIssueNumber(item.issue_number)}
						{:else if item.type === 'regel' && item.meta?.format}
							{item.meta.format}
						{:else if item.type === 'use-case' && item.meta?.severity}
							{item.meta.severity}
						{:else if item.type === 'leitfaden'}
							{(item.meta?.steps ?? []).length} Schr.
						{:else}
							{section.singular}
						{/if}
					</div>

					<div class="item-content">
						<div class="item-title-row">
							<h2 class="item-title">
								<a href={item.url}>{item.title}</a>
							</h2>
							{#if item.type === 'glossar' && item.meta?.en_term}
								<span class="item-en-term mono">{item.meta.en_term}</span>
							{/if}
						</div>

						{#if item.type === 'glossar' && item.meta?.short}
							<p class="item-excerpt">{item.meta.short}</p>
						{:else if item.excerpt}
							<p class="item-excerpt">{item.excerpt}</p>
						{/if}

						{#if item.type === 'glossar' && item.meta?.aliases && item.meta.aliases.length > 0}
							<p class="item-subline">
								<strong>Synonyme:</strong> {item.meta.aliases.join(', ')}
							</p>
						{/if}

						{#if item.type === 'use-case'}
							<div class="spec-chips">
								{#if item.meta?.severity}
									<span class="spec-pill">Schweregrad: {item.meta.severity}</span>
								{/if}
								{#if item.meta?.maturity}
									<span class="spec-pill">Reifegrad: {item.meta.maturity}</span>
								{/if}
								{#each item.meta?.mitre_attack ?? [] as tech (tech)}
									<a href="/suche?mitre={encodeURIComponent(tech)}" class="mitre-chip mono">
										{tech}
									</a>
								{/each}
							</div>
						{/if}

						{#if item.type === 'regel'}
							<div class="spec-chips">
								{#if item.meta?.format}
									<span class="spec-pill mono">{item.meta.format}</span>
								{/if}
								{#if item.meta?.rule_file}
									<span class="spec-pill mono">{item.meta.rule_file}</span>
								{/if}
								{#each item.meta?.mitre_attack ?? [] as tech (tech)}
									<a href="/suche?mitre={encodeURIComponent(tech)}" class="mitre-chip mono">
										{tech}
									</a>
								{/each}
							</div>
						{/if}

						{#if item.type === 'vorlage'}
							<div class="vorlage-bar">
								<div class="spec-chips">
									{#if item.meta?.audience}
										<span class="spec-pill">Zielgruppe: {item.meta.audience}</span>
									{/if}
									<a
										href={item.licenseInfo.url}
										target="_blank"
										rel="noopener noreferrer"
										class="spec-pill mono"
									>
										Lizenz: {item.licenseInfo.id}
									</a>
								</div>
								{#if item.meta?.download}
									<a href={item.meta.download} download class="btn btn--primary btn--sm">
										Herunterladen
									</a>
								{/if}
							</div>
						{/if}

						{#if item.type === 'leitfaden'}
							<div class="spec-chips">
								<span class="spec-pill">
									{(item.meta?.steps ?? []).length}
									{(item.meta?.steps ?? []).length === 1 ? 'Schritt' : 'Schritte'}
								</span>
								{#if item.meta?.estimated_time}
									<span class="spec-pill">Dauer: {item.meta.estimated_time}</span>
								{/if}
							</div>
						{/if}

						<div class="item-meta">
							<a href="{section.path}?topic={encodeURIComponent(item.topic)}" class="topic-tag">
								{item.topic}
							</a>
							{#if item.folderLabel}
								<span class="meta-folder">{item.folderLabel}</span>
							{/if}
							{#each item.tags ?? [] as tag (tag)}
								<a href="{section.path}?tag={encodeURIComponent(tag)}" class="label-chip">
									{tag}
								</a>
							{/each}
							<span class="meta-author">{item.author_name}</span>
							<time class="mono meta-date" datetime={item.published_at || ''}>
								{formatGermanDate(item.published_at)}
							</time>
							<span class="meta-read">{item.readingMinutes} Min.</span>
							<a
								href={item.licenseInfo.url}
								target="_blank"
								rel="noopener noreferrer"
								class="meta-license mono"
								title={item.licenseInfo.name}
							>
								{item.licenseInfo.id}
							</a>
						</div>
					</div>
				</li>
			{/each}
		</ol>
	{/if}
</div>

<style>
	.section-shell {
		padding-top: var(--space-8);
		padding-bottom: 80px;
	}

	.section-tabs {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		padding-bottom: var(--space-6);
		border-bottom: 1px solid var(--line-hairline);
		margin-bottom: var(--space-8);
	}

	.section-tab {
		display: inline-flex;
		align-items: center;
		min-height: 32px;
		padding: 0 12px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-secondary);
		transition:
			border-color 140ms var(--ease),
			color 140ms var(--ease),
			background-color 140ms var(--ease);
	}

	.section-tab:hover {
		border-color: var(--line-control);
		color: var(--ink-primary);
	}

	.section-tab--active {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.section-tab--search {
		margin-left: auto;
	}

	.section-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: var(--space-6);
		padding-bottom: var(--space-6);
		border-bottom: 1px solid var(--line-strong);
	}

	.section-head-main {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		max-width: 66ch;
	}

	.section-title {
		font-size: clamp(28px, 3vw, 38px);
		font-weight: 600;
		letter-spacing: -0.025em;
		line-height: 1.1;
	}

	.section-desc {
		font-size: 15.5px;
		line-height: 1.6;
		color: var(--ink-secondary);
	}

	.section-count {
		font-size: 13px;
		color: var(--ink-muted);
	}

	.filter-bar {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
		gap: var(--space-3);
		align-items: end;
		padding: var(--space-5) 0;
		border-bottom: 1px solid var(--line-hairline);
	}

	.filter-field {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.filter-field label {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-muted);
	}

	.filter-field input,
	.filter-field select {
		height: 36px;
		padding: 0 10px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.filter-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.empty-state {
		margin-top: var(--space-8);
		padding: var(--space-8);
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		max-width: 62ch;
	}

	.empty-state h2 {
		font-size: 20px;
		font-weight: 600;
	}

	.empty-state p {
		font-size: 14.5px;
		line-height: 1.6;
		color: var(--ink-secondary);
	}

	.empty-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		margin-top: var(--space-2);
	}

	.item-list {
		list-style: none;
		padding: 0;
	}

	.item-row {
		display: grid;
		grid-template-columns: 92px minmax(0, 1fr);
		gap: var(--space-5);
		padding: 24px 0;
		border-bottom: 1px solid var(--line-hairline);
	}

	.item-gutter {
		padding-top: 4px;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--accent);
	}

	.item-content {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.item-title-row {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-3);
	}

	.item-title {
		font-size: 20px;
		font-weight: 600;
		line-height: 1.25;
		letter-spacing: -0.015em;
	}

	.item-title a:hover {
		color: var(--accent);
	}

	.item-en-term {
		font-size: 12.5px;
		color: var(--ink-muted);
	}

	.item-excerpt {
		font-size: 14.5px;
		line-height: 1.6;
		color: var(--ink-secondary);
		max-width: 68ch;
	}

	.item-subline {
		font-size: 13px;
		color: var(--ink-muted);
	}

	.spec-chips {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin-top: 2px;
	}

	.spec-pill {
		display: inline-flex;
		align-items: center;
		min-height: 24px;
		padding: 0 8px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.mitre-chip {
		display: inline-flex;
		align-items: center;
		min-height: 24px;
		padding: 0 8px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--accent);
		background-color: var(--accent-soft);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--accent);
	}

	.mitre-chip:hover {
		background-color: var(--accent);
		color: var(--on-accent);
	}

	.vorlage-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		margin-top: var(--space-2);
	}

	.btn--sm {
		height: 32px;
		padding: 0 12px;
		font-size: 12.5px;
	}

	.item-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 10px;
		margin-top: var(--space-2);
		font-size: 12.5px;
		color: var(--ink-muted);
	}

	.label-chip {
		display: inline-flex;
		align-items: center;
		height: 22px;
		padding: 0 7px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--ink-secondary);
	}

	.label-chip:hover {
		border-color: var(--accent);
		color: var(--accent);
	}

	.meta-license:hover {
		color: var(--accent);
		text-decoration: underline;
	}

	@media (max-width: 720px) {
		.item-row {
			grid-template-columns: 1fr;
			gap: var(--space-2);
		}
		.section-tab--search {
			margin-left: 0;
		}
	}
</style>
