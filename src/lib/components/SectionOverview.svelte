<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import EntryRow from '#lib/components/EntryRow.svelte';
	import FilterBar from '#lib/components/FilterBar.svelte';
	import PageHead from '#lib/components/PageHead.svelte';
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import { countLabel, entryChips, entryFacts, gutterLabel } from '#lib/entries';
	import { libraryFilters } from '#lib/filters';
	import type { LicenseInfo, SectionConfig } from '#lib/contentModel';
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
		sectionHidden = false,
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
		sectionHidden?: boolean;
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
	/** Use cases and rules are looked up by technique, so that filter is always there. */
	const primary = $derived(
		section.type === 'use-case' || section.type === 'regel' ? ['topic', 'mitre'] : ['topic']
	);
	const fields = $derived(
		libraryFilters({
			activeTopic,
			activeFolder,
			activeTag,
			activeMitre,
			topics,
			folderOptions,
			tags,
			mitreTechniques
		}).filter((f) => f.options.length > 0 || f.value !== '' || primary.includes(f.name))
	);
</script>

<SeoMeta
	title={`${section.label} — nyxta.dev`}
	description={section.description}
	path={section.path}
	section={sectionHidden ? undefined : section}
/>

<div class="wrap axis-page">
	<PageHead title={section.label} deck={section.description} hidden={sectionHidden} />

	<FilterBar
		action={section.path}
		label="Inhalte filtern"
		query={activeQuery}
		placeholder="Titel, Begriff, MITRE …"
		{fields}
		{primary}
		active={hasActiveFilter}
		count={countLabel(
			items.length,
			totalInSection,
			hasActiveFilter,
			section.singular,
			section.label
		)}
	/>

	{#if items.length === 0}
		<EmptyState
			title={hasActiveFilter ? `Keine Treffer in ${section.label}` : section.emptyHeadline}
			text={hasActiveFilter
				? 'Für diese Filterkombination liegt aktuell kein veröffentlichter Inhalt vor.'
				: section.emptyText}
		>
			{#if hasActiveFilter}
				<a href={section.path} class="btn btn--primary">Alle {section.label} zeigen</a>
			{:else}
				<a href="/" class="btn btn--secondary">Zur Startseite</a>
			{/if}
			{#if session}
				<a href="/cms" class="btn btn--secondary">Im CMS anlegen</a>
			{/if}
		</EmptyState>
	{:else}
		<ol class="plain-list">
			{#each items as item (item.id)}
				<EntryRow
					variant="wide"
					gutter={gutterLabel(item, true)}
					title={item.title}
					href={item.url}
					excerpt={item.excerpt}
					facts={entryFacts(item, section.path, { detailed: true, inOwnSection: true })}
					chips={entryChips(item, section.path)}
					action={item.type === 'vorlage' && item.meta?.download ? download : undefined}
				/>
				{#snippet download()}
					<a href={item.meta?.download} download class="btn btn--primary">Herunterladen</a>
				{/snippet}
			{/each}
		</ol>
	{/if}
</div>
