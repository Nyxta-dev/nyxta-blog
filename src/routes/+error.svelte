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

<div class="wrap axis-page">
	<div class="axis-row">
		<p class="axis-gutter">
			<span class="axis-note">Fehler</span>
			<span class="axis-value">{status}</span>
		</p>
		<div class="axis-body error-body">
			<h1 class="axis-title">
				{status === 404 ? 'Seite nicht gefunden' : 'Etwas ist schiefgelaufen'}
			</h1>
			<p>{message}</p>
			<div class="error-actions">
				<a href="/" class="btn btn--primary">Zur Startseite</a>
				<a href="/suche" class="btn btn--secondary">Suche öffnen</a>
			</div>
		</div>
	</div>
</div>

<style>
	.error-body {
		max-width: var(--prose-max);
	}

	.error-body p {
		margin-top: var(--space-4);
		font-size: var(--text-lg);
		line-height: 1.6;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.error-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		margin-top: var(--space-6);
	}
</style>
