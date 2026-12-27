<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import EntryRow from '#lib/components/EntryRow.svelte';
	import FilterBar from '#lib/components/FilterBar.svelte';
	import PageHead from '#lib/components/PageHead.svelte';
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import { countLabel, entryChips, entryFacts, gutterLabel } from '#lib/entries';
	import { libraryFilters, type FilterField } from '#lib/filters';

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
	const fields = $derived<FilterField[]>([
		{
			name: 'type',
			label: 'Typ',
			value: data.activeType,
			all: 'Alle Typen',
			options: data.typeCounts.map((t) => ({ value: t.type, label: t.label, count: t.count }))
		},
		...libraryFilters(data)
	]);
</script>

<SeoMeta
	title="Suche & Filter — nyxta.dev"
	description="Volltextsuche und kombinierbare Filter über alle Inhalte auf nyxta.dev nach Typ, Thema, Ordner, Tag und MITRE ATT&CK."
	path="/suche"
/>

<div class="wrap axis-page">
	<PageHead
		title="Suche & Filter"
		deck="Durchsuche alle veröffentlichten Inhalte nach Volltext, Inhaltstyp, Thema, Ordner, Tag und MITRE-ATT&CK-Technik. Alle Filter sind frei kombinierbar und direkt über die URL teilbar."
	/>

	<FilterBar
		action="/suche"
		label="Bibliothek durchsuchen"
		query={data.activeQuery}
		queryLabel="Suchbegriff"
		placeholder="z. B. CrowdSec, T1059, Sysmon, Incident Response …"
		{fields}
		primary={['type', 'topic']}
		submit="Suchen"
		active={hasAnyFilter}
		count={countLabel(data.items.length, data.totalPublished, hasAnyFilter, 'Inhalt', 'Inhalte')}
	/>

	{#if data.items.length === 0}
		<EmptyState
			title="Keine passenden Inhalte gefunden"
			text="Versuche einen anderen Suchbegriff oder entferne einzelne Filter, um mehr Ergebnisse zu sehen."
		>
			<a href="/suche" class="btn btn--secondary">Alle Filter zurücksetzen</a>
		</EmptyState>
	{:else}
		<ol class="plain-list">
			{#each data.items as item (item.id)}
				<EntryRow
					variant="wide"
					gutter={gutterLabel(item)}
					title={item.title}
					href={item.url}
					excerpt={(item.type === 'glossar' && item.meta?.short) || item.excerpt}
					facts={entryFacts(item, '/suche', { detailed: true })}
					chips={entryChips(item, '/suche')}
				/>
			{/each}
		</ol>
	{/if}
</div>
