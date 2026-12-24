<script lang="ts">
	import GlossaryOverview from '#lib/components/GlossaryOverview.svelte';
	let { data } = $props();
</script>

<GlossaryOverview
	section={data.section}
	sectionHidden={data.sectionHidden}
	groups={data.groups}
	count={data.count}
	totalInSection={data.totalInSection}
	activeTopic={data.activeTopic}
	activeQuery={data.activeQuery}
	hasActiveFilter={data.hasActiveFilter}
	topics={data.topics}
	session={data.session}
/>
