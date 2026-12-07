<script lang="ts">
	let {
		portalUrl = 'https://portal.nyxta.dev',
		repoUrl = 'https://github.com/Nyxta-dev/nyxta-blog'
	}: { portalUrl?: string; repoUrl?: string } = $props();
</script>

<footer class="footer">
	<div class="wrap footer-inner">
		<div class="footer-col">
			<p class="footer-title">nyxta.dev</p>
			<p class="footer-meta">Geschrieben von Cedric &amp; Tom</p>
		</div>
		<div class="footer-links">
			<a href="/suche">Suche</a>
			<a href="/kontakt">Kontakt</a>
			<a href="/rss.xml">RSS-Feed</a>
			<a href="/llms.txt">llms.txt</a>
			<a href={repoUrl} target="_blank" rel="noopener noreferrer">GitHub</a>
			<a href={portalUrl} target="_blank" rel="noopener noreferrer">Nyxta Portal</a>
			<a href="/partnerhinweise">Partnerhinweise</a>
			<a href="/impressum">Impressum</a>
			<a href="/datenschutz">Datenschutz</a>
			<a href="/cms">Redaktion</a>
		</div>
	</div>
</footer>

<style>
	.footer {
		margin-top: auto;
		border-top: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	.footer-inner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-6);
		padding-top: var(--space-8);
		padding-bottom: var(--space-8);
	}

	.footer-col {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.footer-title {
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
	}

	.footer-meta {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.footer-links {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-6);
		font-size: 12px;
		color: var(--ink-secondary);
	}

	.footer-links a {
		display: inline-flex;
		align-items: center;
		min-height: 24px;
		padding: 2px 0;
	}

	.footer-links a:hover {
		color: var(--ink-primary);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.footer-links a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 760px) {
		.footer-inner {
			flex-direction: column;
			align-items: flex-start;
		}
		.footer-links {
			gap: var(--space-4);
		}
	}
</style>
