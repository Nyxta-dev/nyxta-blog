<script lang="ts">
	let {
		portalUrl = 'https://portal.nyxta.dev',
		repoUrl = 'https://github.com/Nyxta-dev/nyxta-blog'
	}: { portalUrl?: string; repoUrl?: string } = $props();

	const groups = $derived([
		{
			title: 'Bibliothek',
			links: [
				{ href: '/suche', text: 'Suche' },
				{ href: '/rss.xml', text: 'RSS-Feed' },
				{ href: '/llms.txt', text: 'llms.txt' }
			]
		},
		{
			title: 'Projekt',
			links: [
				{ href: '/about', text: 'Über nyxta.dev' },
				{ href: '/kontakt', text: 'Kontakt' },
				{ href: repoUrl, text: 'GitHub', external: true },
				{ href: portalUrl, text: 'Nyxta Portal', external: true },
				{ href: '/cms', text: 'Redaktion' }
			]
		},
		{
			title: 'Rechtliches',
			links: [
				{ href: '/impressum', text: 'Impressum' },
				{ href: '/datenschutz', text: 'Datenschutz' },
				{ href: '/partnerhinweise', text: 'Partnerhinweise' }
			]
		}
	]);
</script>

<footer class="footer">
	<div class="wrap footer-grid">
		<p class="axis-gutter">
			<a href="/" class="axis-value">nyxta.dev</a>
			<span class="axis-note">Geschrieben von Cedric &amp;&nbsp;Tom</span>
		</p>

		{#each groups as group (group.title)}
			<div class="footer-group">
				<h2>{group.title}</h2>
				<ul class="plain-list">
					{#each group.links as link (link.href)}
						<li>
							<a
								href={link.href}
								target={link.external ? '_blank' : undefined}
								rel={link.external ? 'noopener noreferrer' : undefined}>{link.text}</a
							>
						</li>
					{/each}
				</ul>
			</div>
		{/each}
	</div>
</footer>

<style>
	.footer {
		margin-top: auto;
		border-top: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	/* Same edges as the page above: gutter, text axis, right column */
	.footer-grid {
		display: grid;
		grid-template-columns:
			var(--gutter) minmax(0, 1fr) minmax(0, 1fr)
			calc(var(--aside-col) - var(--space-10));
		column-gap: var(--gutter-gap);
		align-items: baseline;
		padding-top: var(--space-10);
		padding-bottom: var(--space-12);
	}

	h2 {
		margin-bottom: var(--space-1);
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 1.5;
	}

	.footer-group a {
		display: inline-flex;
		align-items: center;
		min-height: 28px;
		font-size: var(--text-sm);
		color: var(--ink-secondary);
	}

	.footer-group a:hover {
		color: var(--ink-primary);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	@media (max-width: 720px) {
		.footer-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			row-gap: var(--space-6);
			padding-top: var(--space-8);
			padding-bottom: var(--space-10);
		}

		.axis-gutter {
			grid-column: 1 / -1;
		}

		/* Beside the first and the third group, so the footer stays short */
		.footer-group:nth-of-type(2) {
			grid-row: 2 / span 2;
			grid-column: 2;
		}
	}

	@media (hover: none), (pointer: coarse) {
		.footer-group a {
			min-height: 40px;
		}
	}
</style>
