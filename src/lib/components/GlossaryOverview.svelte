<script lang="ts">
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import type { SectionConfig } from '#lib/contentModel';
	import type { GlossaryGroup } from '#lib/glossaryIndex';
	import type { PublicSession } from '#lib/server/auth';
	import type { TopicCount } from '#lib/server/db';

	let {
		section,
		sectionHidden = false,
		groups,
		count,
		totalInSection,
		activeTopic,
		activeQuery,
		hasActiveFilter,
		topics,
		session
	}: {
		section: SectionConfig;
		sectionHidden?: boolean;
		groups: GlossaryGroup[];
		count: number;
		totalInSection: number;
		activeTopic: string;
		activeQuery: string;
		hasActiveFilter: boolean;
		topics: TopicCount[];
		session: PublicSession | null;
	} = $props();
</script>

<SeoMeta
	title={`${section.label} — nyxta.dev`}
	description={section.description}
	path={section.path}
	section={sectionHidden ? undefined : section}
/>

<div class="wrap section-shell">
	{#if sectionHidden}
		<div class="section-hidden-banner" role="status">
			<span>
				<strong>Redaktionsvorschau:</strong> Der Bereich „{section.label}“ ist aktuell für Besucher
				ausgeblendet und kann im <a href="/cms">CMS unter Bereiche</a> aktiviert werden.
			</span>
		</div>
	{/if}

	<header class="section-head">
		<div class="section-head-main">
			<h1 class="section-title">{section.label}</h1>
			<p class="section-desc">{section.description}</p>
		</div>
		<div class="section-count mono">
			{#if hasActiveFilter}
				{count} von {totalInSection} {totalInSection === 1 ? 'Begriff' : 'Begriffen'}
			{:else}
				{count} {count === 1 ? 'Begriff' : 'Begriffe'}
			{/if}
		</div>
	</header>

	{#if totalInSection === 0}
		<div class="empty-state">
			<h2>{section.emptyHeadline}</h2>
			<p>{section.emptyText}</p>
			<div class="empty-actions">
				<a href="/" class="btn btn--secondary">Zur Startseite</a>
				{#if session}
					<a href="/cms" class="btn btn--secondary">Im CMS anlegen</a>
				{/if}
			</div>
		</div>
	{:else}
		<form class="filter-bar" method="GET" action={section.path} aria-label="Glossar filtern">
			<div class="filter-field">
				<label for="g-q">Suche</label>
				<input
					id="g-q"
					type="search"
					name="q"
					value={activeQuery}
					placeholder="Begriff, Synonym oder englischer Name"
				/>
			</div>

			<div class="filter-field">
				<label for="g-topic">Thema</label>
				<select id="g-topic" name="topic">
					<option value="">Alle Themen</option>
					{#each topics as t (t.topic)}
						<option value={t.topic} selected={activeTopic.toLowerCase() === t.topic.toLowerCase()}>
							{t.topic} ({t.count})
						</option>
					{/each}
				</select>
			</div>

			<div class="filter-actions">
				<button type="submit" class="btn btn--primary">Filtern</button>
				{#if hasActiveFilter}
					<a href={section.path} class="btn btn--secondary">Zurücksetzen</a>
				{/if}
			</div>
		</form>

		{#if count === 0}
			<div class="empty-state">
				<h2>Keine Begriffe gefunden</h2>
				<p>
					{activeQuery
						? `Zu „${activeQuery}“ steht hier noch nichts. Prüfe die Schreibweise oder zeige alle Begriffe.`
						: 'Für diese Auswahl ist noch kein Begriff veröffentlicht.'}
				</p>
				<div class="empty-actions">
					<a href={section.path} class="btn btn--primary">Alle Begriffe zeigen</a>
					{#if session}
						<a href="/cms" class="btn btn--secondary">Im CMS anlegen</a>
					{/if}
				</div>
			</div>
		{:else}
			<div class="index">
				<nav class="letter-bar" aria-label="Zum Buchstaben springen">
					<ul>
						{#each groups as group (group.id)}
							{#if group.entries.length > 0}
								<li><a href="#{group.id}" class="letter">{group.letter}</a></li>
							{:else}
								<li aria-hidden="true"><span class="letter letter--empty">{group.letter}</span></li>
							{/if}
						{/each}
					</ul>
				</nav>

				{#each groups.filter((g) => g.entries.length > 0) as group (group.id)}
					<section id={group.id} class="group">
						<h2 class="group-letter">{group.letter}</h2>
						<dl>
							{#each group.entries as entry (entry.slug)}
								<div class="entry">
									<dt>
										<a href={entry.url} class="entry-term">{entry.title}</a>
										{#if entry.englishName}
											<span class="entry-en" lang="en">{entry.englishName}</span>
										{/if}
									</dt>
									<dd>{entry.short}</dd>
								</div>
							{/each}
						</dl>
					</section>
				{/each}
			</div>
		{/if}
	{/if}
</div>

<style>
	.section-shell {
		padding-top: var(--space-8);
		padding-bottom: 80px;
	}

	.section-hidden-banner {
		margin-bottom: var(--space-5);
		padding: 10px 14px;
		border: 1px solid var(--line-control);
		border-left: 3px solid var(--accent);
		border-radius: var(--radius-xs);
		background-color: var(--accent-soft);
		font-size: 13px;
		color: var(--ink-primary);
	}

	.section-hidden-banner a {
		color: var(--accent);
		text-decoration: underline;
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
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) auto;
		gap: var(--space-3);
		align-items: end;
		padding: var(--space-5) 0;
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
		width: 100%;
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
		overflow-wrap: anywhere;
	}

	.empty-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		margin-top: var(--space-2);
	}

	.index {
		--letter-bar-height: 52px;
	}

	/* One scrolling row keeps the height fixed, so jump targets can clear the bar. */
	.letter-bar {
		position: sticky;
		top: 0;
		z-index: 10;
		border-top: 1px solid var(--line-hairline);
		border-bottom: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	.letter-bar ul {
		display: flex;
		align-items: center;
		height: var(--letter-bar-height);
		padding: 0;
		list-style: none;
		overflow-x: auto;
		scrollbar-width: thin;
	}

	.letter-bar li {
		flex: 1 0 auto;
	}

	.letter {
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 32px;
		height: 36px;
		padding: 0 6px;
		border-radius: var(--radius-xs);
		font-size: 14px;
		font-weight: 600;
		white-space: nowrap;
		color: var(--accent);
	}

	a.letter {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	a.letter:hover {
		background-color: var(--accent-soft);
	}

	a.letter:focus-visible {
		outline-offset: -2px;
	}

	.letter--empty {
		font-weight: 400;
		color: var(--line-control);
	}

	.group {
		display: grid;
		grid-template-columns: 92px minmax(0, 1fr);
		gap: var(--space-5);
		padding: var(--space-6) 0;
		border-bottom: 1px solid var(--line-hairline);
		scroll-margin-top: var(--letter-bar-height);
	}

	.group-letter {
		font-size: 24px;
		font-weight: 600;
		line-height: 1.25;
		color: var(--accent);
	}

	dl {
		margin: 0;
	}

	.entry {
		display: grid;
		grid-template-columns: minmax(0, 280px) minmax(0, 1fr);
		gap: var(--space-6);
		padding: var(--space-3) 0;
		overflow-wrap: anywhere;
	}

	.entry:first-child {
		padding-top: 4px;
	}

	.entry + .entry {
		border-top: 1px solid var(--line-hairline);
	}

	.entry-term {
		font-size: 16px;
		font-weight: 600;
		line-height: 1.35;
		color: var(--ink-primary);
		scroll-margin-top: calc(var(--letter-bar-height) + var(--space-3));
	}

	.entry-term:hover {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.entry-en {
		display: block;
		margin-top: 2px;
		font-size: 12.5px;
		color: var(--ink-muted);
	}

	dd {
		margin: 0;
		max-width: 68ch;
		font-size: 14.5px;
		line-height: 1.6;
		color: var(--ink-secondary);
	}

	@media (hover: none), (pointer: coarse) {
		.letter {
			min-width: 44px;
			height: 44px;
		}
	}

	@media (max-width: 720px) {
		.filter-bar,
		.group,
		.entry {
			grid-template-columns: minmax(0, 1fr);
		}
		.group {
			gap: var(--space-2);
		}
		.entry {
			gap: 4px;
		}
	}

	@media print {
		.filter-bar,
		.letter-bar {
			display: none;
		}
	}
</style>
