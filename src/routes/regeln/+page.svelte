<script lang="ts">
	import SectionOverview from '#lib/components/SectionOverview.svelte';
	let { data } = $props();
</script>

<SectionOverview
	section={data.section}
	sectionHidden={data.sectionHidden}
	items={data.items}
	totalInSection={data.totalInSection}
	activeTopic={data.activeTopic}
	activeFolder={data.activeFolder}
	activeTag={data.activeTag}
	activeMitre={data.activeMitre}
	activeQuery={data.activeQuery}
	topics={data.topics}
	tags={data.tags}
	mitreTechniques={data.mitreTechniques}
	folderOptions={data.folderOptions}
	session={data.session}
/>
