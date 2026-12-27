<script lang="ts">
	let {
		src,
		alt,
		drawing,
		compact = false,
		priority = false
	}: {
		src: string;
		alt: string;
		drawing: boolean;
		compact?: boolean;
		priority?: boolean;
	} = $props();
</script>

<div class="cover" class:drawing class:compact>
	<img
		{src}
		{alt}
		fetchpriority={priority ? 'high' : 'auto'}
		loading={priority ? 'eager' : 'lazy'}
		decoding="async"
	/>
</div>

<style>
	.cover {
		overflow: hidden;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-subtle);
	}

	img {
		display: block;
		width: 100%;
		aspect-ratio: 16 / 9;
		max-height: 540px;
		object-fit: cover;
	}

	.compact img {
		max-height: 280px;
	}

	/* Draw snapshots have transparent paper. Keep the entire diagram, including edge labels.
	   They stand on the page without a box, because a drawing often brings its own outline. */
	.drawing {
		border: 0;
		border-radius: 0;
		background-color: transparent;
	}

	.drawing.compact {
		padding: min(3%, var(--space-5));
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
	}

	.drawing img {
		width: auto;
		max-width: 100%;
		max-height: 520px;
		margin-inline: auto;
		aspect-ratio: auto;
		object-fit: contain;
	}

	.drawing.compact img {
		max-height: 240px;
	}

	:global(:root[data-theme='dark']) .drawing img {
		filter: invert(93%) hue-rotate(180deg);
	}
</style>
