<script lang="ts">
	import ContentDetail from '#lib/components/ContentDetail.svelte';
	let { data } = $props();
</script>

<ContentDetail
	section={data.section}
	sectionHidden={data.sectionHidden}
	post={data.post}
	licenseInfo={data.licenseInfo}
	complianceNotice={data.complianceNotice}
	reviewOverdue={data.reviewOverdue}
	relatedPosts={data.relatedPosts}
	backlinks={data.backlinks}
	guideSteps={data.guideSteps}
	activeStep={data.activeStep}
	newerPost={data.newerPost}
	olderPost={data.olderPost}
	siteUrl={data.site.url}
	session={data.session}
/>
