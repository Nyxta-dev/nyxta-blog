<script lang="ts">
	import NyxtaLogo from '#lib/components/NyxtaLogo.svelte';

	let { data } = $props();
</script>

<svelte:head>
	<title>Redaktion — Anmeldung — nyxta.dev</title>
</svelte:head>

<main class="login-page">
	<div class="login-card">
		<div class="login-accent" aria-hidden="true"></div>
		<div class="login-body">
			<div class="login-brand">
				<NyxtaLogo size="sm" decorative />
			</div>

			<div class="login-head">
				<h1>Redaktion</h1>
				<p>Anmeldung für die Autoren von nyxta.dev.</p>
			</div>

			{#if data.errorMessage}
				<p class="login-error" role="alert">{data.errorMessage}</p>
			{/if}

			{#if data.oidcEnabled}
				<a href="/cms/auth/oidc" class="btn btn--primary btn--block">
					Mit {data.oidcProviderName}-Konto anmelden
				</a>
			{:else}
				<p class="login-config-note" role="status">
					Die Nyxta-Anmeldung (OIDC) ist in dieser Umgebung noch nicht konfiguriert. Bitte
					<code>OIDC_ISSUER</code>, <code>OIDC_CLIENT_ID</code> und <code>OIDC_CLIENT_SECRET</code>
					setzen.
				</p>
			{/if}

			<a href="/" class="login-back">Zurück zu nyxta.dev</a>
		</div>
	</div>
</main>

<style>
	.login-page {
		min-height: 100dvh;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-6);
		background-color: var(--bg-subtle);
	}

	.login-card {
		width: 100%;
		max-width: 420px;
		background-color: var(--bg-page);
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-md);
		overflow: hidden;
	}

	.login-accent {
		height: 2px;
		background-color: var(--accent);
	}

	.login-body {
		padding: var(--space-8);
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.login-brand {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		font-size: 16px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.login-head {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.login-head h1 {
		font-size: 24px;
		font-weight: 600;
		letter-spacing: -0.015em;
	}

	.login-head p {
		font-size: 14px;
		color: var(--ink-secondary);
	}

	.login-error {
		padding: 10px 12px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--status-danger);
		font-size: 13px;
		color: var(--status-danger);
	}

	.login-config-note {
		padding: 2px 0 2px 12px;
		border-left: 2px solid var(--line-control);
		font-size: 13px;
		line-height: 1.55;
		color: var(--ink-secondary);
	}

	.login-config-note code {
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--ink-primary);
	}

	.login-back {
		font-size: 12px;
		color: var(--ink-muted);
		align-self: flex-start;
	}

	.login-back:hover {
		color: var(--ink-primary);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
