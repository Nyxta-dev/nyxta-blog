<script lang="ts">
	import { GLOSSARY_LINK, attachGlossaryCard, placeCard } from '#lib/glossaryCard';

	let { container, html }: { container: HTMLElement | undefined; html: string } = $props();

	const uid = $props.id();
	let active = $state.raw<{ link: HTMLAnchorElement; line: number } | null>(null);
	let descriptions = $state.raw<string[]>([]);
	let position = $state.raw({ left: 0, top: 0 });
	let cardEl = $state<HTMLElement>();
	let controller: ReturnType<typeof attachGlossaryCard> | undefined;

	// Going from one entry to the next keeps the container and only swaps its html.
	$effect(() => {
		if (!container || !html) return;

		descriptions = [...container.querySelectorAll<HTMLAnchorElement>(GLOSSARY_LINK)].map(
			(link, i) => {
				link.setAttribute('aria-describedby', `${uid}-${i}`);
				const { glossaryEn, glossaryShort } = link.dataset;
				return [glossaryEn && `Englisch: ${glossaryEn}.`, glossaryShort].filter(Boolean).join(' ');
			}
		);

		const attached = attachGlossaryCard(container, {
			card: () => cardEl,
			show: (link, pointerY) => {
				const lines = [...link.getClientRects()];
				const line = lines.findIndex(
					(r) => pointerY !== undefined && pointerY >= r.top && pointerY <= r.bottom
				);
				active = { link, line: Math.max(0, line) };
			},
			hide: () => (active = null)
		});
		controller = attached;
		return () => attached.destroy();
	});

	$effect(() => {
		if (!active || !cardEl) return;
		const { link, line } = active;
		const card = cardEl;

		function place() {
			const bounds = link.getBoundingClientRect();
			const viewport = {
				width: document.documentElement.clientWidth,
				height: window.innerHeight
			};
			if (bounds.bottom < 0 || bounds.top > viewport.height) {
				controller?.close();
				return;
			}
			position = placeCard(
				{
					left: link.getClientRects()[line]?.left ?? bounds.left,
					top: bounds.top,
					bottom: bounds.bottom
				},
				{ width: card.offsetWidth, height: card.offsetHeight },
				viewport
			);
		}

		place();
		window.addEventListener('scroll', place, { capture: true, passive: true });
		window.addEventListener('resize', place);
		return () => {
			window.removeEventListener('scroll', place, { capture: true });
			window.removeEventListener('resize', place);
		};
	});
</script>

{#each descriptions as text, i (i)}
	<p id="{uid}-{i}" hidden>{text}</p>
{/each}

{#if active}
	{@const { glossaryTerm, glossaryEn, glossaryShort } = active.link.dataset}
	<div
		bind:this={cardEl}
		class="glossary-card"
		role="note"
		style:left="{position.left}px"
		style:top="{position.top}px"
		onpointerenter={(e) => e.pointerType === 'mouse' && controller?.hold()}
		onpointerleave={(e) => e.pointerType === 'mouse' && controller?.release()}
	>
		<p class="card-term">{glossaryTerm}</p>
		{#if glossaryEn}
			<p class="card-en" lang="en">{glossaryEn}</p>
		{/if}
		{#if glossaryShort}
			<p class="card-short">{glossaryShort}</p>
		{/if}
		<!-- By keyboard the term itself leads to the entry, a second tab stop would only repeat it. -->
		<a class="card-link" href={active.link.getAttribute('href')} tabindex="-1">
			Zum Glossar<span class="sr-only">: {glossaryTerm}</span>
		</a>
	</div>
{/if}

<style>
	.glossary-card {
		position: fixed;
		z-index: 35;
		width: max-content;
		max-width: min(320px, calc(100vw - 32px));
		max-height: calc(100vh - 32px);
		overflow-y: auto;
		padding: var(--space-4);
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		box-shadow: var(--shadow-popover);
		overflow-wrap: anywhere;
	}

	.card-term {
		font-size: var(--text-md);
		font-weight: 600;
		line-height: 1.35;
		color: var(--ink-primary);
	}

	.card-en {
		font-size: var(--text-sm);
		color: var(--ink-muted);
	}

	.card-short {
		margin-top: var(--space-2);
		font-size: var(--text-sm);
		line-height: 1.55;
		color: var(--ink-secondary);
	}

	.card-link {
		display: inline-flex;
		align-items: center;
		min-height: 24px;
		margin-top: var(--space-2);
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.card-link:hover {
		color: var(--accent-hover);
	}

	@media (hover: none), (pointer: coarse) {
		.card-link {
			min-height: 44px;
			margin-top: 0;
		}
	}

	@media print {
		.glossary-card {
			display: none;
		}
	}
</style>
