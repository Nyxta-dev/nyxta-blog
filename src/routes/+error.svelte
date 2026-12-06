<script lang="ts">
	import { page } from '$app/state';

	const status = $derived(page.status || 404);
	const message = $derived(
		status === 404
			? 'Diese Seite oder dieser Beitrag existiert nicht oder wurde unter einer anderen Adresse veröffentlicht.'
			: page.error?.message || 'Beim Laden dieser Seite ist ein unerwarteter Fehler aufgetreten.'
	);
</script>

<svelte:head>
	<title>{status} — nyxta.dev</title>
</svelte:head>

<div class="wrap error-shell">
	<div class="error-col">
		<span class="mono error-code">{status}</span>
		<h1>{status === 404 ? 'Seite nicht gefunden' : 'Etwas ist schiefgelaufen'}</h1>
		<p class="error-copy">{message}</p>
		<div class="error-actions">
			<a href="/" class="btn btn--primary">Alle Beiträge</a>
			<a href="/about" class="btn btn--secondary">Über nyxta.dev</a>
		</div>
	</div>
</div>

<style>
	.error-shell {
		padding-top: 72px;
		padding-bottom: 96px;
	}

	.error-col {
		max-width: var(--prose-max);
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.error-code {
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
	}

	h1 {
		font-size: clamp(28px, 3.6vw, 40px);
		font-weight: 600;
		line-height: 1.12;
		letter-spacing: -0.025em;
		color: var(--ink-primary);
	}

	.error-copy {
		font-family: var(--font-serif);
		font-size: 18px;
		line-height: 1.62;
		color: var(--ink-secondary);
	}

	.error-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		padding-top: var(--space-2);
	}

	a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
