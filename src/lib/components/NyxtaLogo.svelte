<script lang="ts">
	// Offizielles Nyxta-Zeichen (ADR-0021): Ring aus vier Segmenten und Punkt in der Textfarbe,
	// oberes rechtes Viertel in der Akzentfarbe (--accent).
	let {
		size = 'sm',
		mark = false,
		decorative = false
	}: { size?: 'xs' | 'sm' | 'md' | 'lg'; mark?: boolean; decorative?: boolean } = $props();
	const clip = $props.id();
</script>

<svg
	class="nx-logo nx-logo--{size}"
	viewBox={mark ? '0 0 52 52' : '0 0 203 52'}
	fill="none"
	role={decorative ? undefined : 'img'}
	aria-label={decorative ? undefined : 'Nyxta'}
	aria-hidden={decorative ? 'true' : undefined}
	focusable="false"
>
	<defs>
		<clipPath id={clip}>
			<rect x="-4" y="0" width="147" height="24" />
		</clipPath>
	</defs>
	<g transform="scale(0.8125)" stroke-width="7.5">
		<path class="quarter" d="M36.61,12.03 A20.5,20.5 0 0 1 51.97,27.39" />
		<path d="M51.97,36.61 A20.5,20.5 0 0 1 36.61,51.97" stroke="currentColor" />
		<path d="M27.39,51.97 A20.5,20.5 0 0 1 12.03,36.61" stroke="currentColor" />
		<path d="M12.03,27.39 A20.5,20.5 0 0 1 27.39,12.03" stroke="currentColor" />
		<circle cx="32" cy="32" r="7" fill="currentColor" />
	</g>
	{#if !mark}
		<g transform="translate(62 14)">
			<g clip-path="url(#{clip})">
				<g stroke="currentColor" stroke-width="3.2" stroke-linejoin="miter" stroke-miterlimit="10">
					<path transform="translate(1.6 0)" d="M0,30.4 L0,0 L17,24 L17,-6.4" />
					<path transform="translate(30.8 0)" d="M-4.1,-4.92 L10,12 L24.1,-4.92 M10,12 L10,30.4" />
					<path
						transform="translate(63 0)"
						d="M-3.84,-5.12 L21.84,29.12 M21.84,-5.12 L-3.84,29.12"
					/>
					<path transform="translate(93.2 0)" d="M-1.6,1.6 L17.6,1.6 M8,1.6 L8,30.4" />
					<path transform="translate(117.4 0)" d="M-2.46,29.91 L10,0 L22.46,29.91" />
				</g>
			</g>
		</g>
	{/if}
</svg>

<style>
	.nx-logo {
		display: block;
		flex: none;
		width: auto;
		height: 28px;
		color: var(--ink-primary);
	}

	.nx-logo--xs {
		height: 22px;
	}

	.nx-logo--sm {
		height: 26px;
	}

	.nx-logo--md {
		height: 32px;
	}

	.nx-logo--lg {
		height: 40px;
	}

	.quarter {
		stroke: var(--accent);
	}
</style>
