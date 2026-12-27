<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import FilterBar from '#lib/components/FilterBar.svelte';
	import PageHead from '#lib/components/PageHead.svelte';
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import { countLabel } from '#lib/entries';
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

<div class="wrap axis-page">
	<PageHead title={section.label} deck={section.description} hidden={sectionHidden} />

	{#if totalInSection === 0}
		<EmptyState title={section.emptyHeadline} text={section.emptyText}>
			<a href="/" class="btn btn--secondary">Zur Startseite</a>
			{#if session}
				<a href="/cms" class="btn btn--secondary">Im CMS anlegen</a>
			{/if}
		</EmptyState>
	{:else}
		<FilterBar
			action={section.path}
			label="Glossar filtern"
			query={activeQuery}
			queryLabel="Suche"
			placeholder="Begriff, Synonym oder englischer Name"
			fields={[
				{
					name: 'topic',
					label: 'Thema',
					value: activeTopic,
					all: 'Alle Themen',
					options: topics.map((t) => ({ value: t.topic, label: t.topic, count: t.count }))
				}
			]}
			active={hasActiveFilter}
			count={countLabel(count, totalInSection, hasActiveFilter, 'Begriff', 'Begriffe')}
		/>

		{#if count === 0}
			<EmptyState
				title="Keine Begriffe gefunden"
				text={activeQuery
					? `Zu „${activeQuery}“ steht hier noch nichts. Prüfe die Schreibweise oder zeige alle Begriffe.`
					: 'Für diese Auswahl ist noch kein Begriff veröffentlicht.'}
			>
				<a href={section.path} class="btn btn--primary">Alle Begriffe zeigen</a>
				{#if session}
					<a href="/cms" class="btn btn--secondary">Im CMS anlegen</a>
				{/if}
			</EmptyState>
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
					<section id={group.id} class="axis-row group">
						<h2 class="group-letter">{group.letter}</h2>
						<dl class="axis-body">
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
	.index {
		--letter-bar-height: 52px;
	}

	/* One scrolling row keeps the height fixed, so jump targets can clear the bar. */
	.letter-bar {
		position: sticky;
		top: 0;
		z-index: 10;
		padding-left: var(--axis);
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
		font-size: var(--text-sm);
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
		padding: var(--space-6) 0;
		border-bottom: 1px solid var(--line-hairline);
		scroll-margin-top: var(--letter-bar-height);
	}

	.group-letter {
		font-size: var(--text-2xl);
		font-weight: 600;
		line-height: 1.25;
		color: var(--accent);
	}

	.entry {
		display: grid;
		grid-template-columns: minmax(0, 280px) minmax(0, 1fr);
		align-items: baseline;
		gap: var(--space-6);
		padding: var(--space-3) 0;
		overflow-wrap: anywhere;
	}

	dl {
		margin: 0;
	}

	.entry:first-child {
		padding-top: 0;
	}

	.entry + .entry {
		border-top: 1px solid var(--line-hairline);
	}

	.entry-term {
		display: inline-block;
		font-size: var(--text-lg);
		font-weight: 600;
		line-height: 24px;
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
		margin-top: var(--space-1);
		font-size: var(--text-sm);
		color: var(--ink-muted);
	}

	dd {
		margin: 0;
		max-width: 68ch;
		font-size: var(--text-md);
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
		.letter-bar {
			padding-left: 0;
		}
		.group {
			row-gap: var(--space-2);
		}
		.entry {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-1);
		}
	}

	@media print {
		.letter-bar {
			display: none;
		}
	}
</style>
