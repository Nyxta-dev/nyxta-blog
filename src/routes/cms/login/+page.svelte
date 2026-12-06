<script lang="ts">
	let { data, form } = $props();

	const errorMessage = $derived(form?.error || data.errorParam || '');
</script>

<svelte:head>
	<title>Redaktion — Anmeldung — nyxta.dev</title>
</svelte:head>

<div class="login-page">
	<div class="login-card">
		<div class="login-accent" aria-hidden="true"></div>
		<div class="login-body">
			<div class="login-brand">
				<svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
					<rect x="1" y="1" width="20" height="20" rx="2" stroke="currentColor" stroke-width="1.75" />
					<path
						d="M6.5 15.5V6.5L15.5 15.5V6.5"
						stroke="var(--accent)"
						stroke-width="2"
						stroke-linecap="square"
						stroke-linejoin="miter"
					/>
				</svg>
				<span>nyxta.dev</span>
			</div>

			<div class="login-head">
				<h1>Redaktion</h1>
				<p>Anmeldung für die Autoren von nyxta.dev.</p>
			</div>

			{#if errorMessage}
				<p class="login-error" role="alert">{errorMessage}</p>
			{/if}

			{#if data.oidcEnabled}
				<a href="/cms/auth/oidc" class="btn btn--primary btn--block">
					Mit {data.oidcProviderName}-Konto anmelden
				</a>
			{/if}

			{#if data.oidcEnabled && data.localEnabled}
				<div class="login-sep">
					<span>oder lokal</span>
				</div>
			{/if}

			{#if data.localEnabled}
				<form method="POST" action="?/local" class="login-form">
					<label class="field">
						<span class="field-label">E-Mail</span>
						<input
							class="field-input"
							type="email"
							name="email"
							value={form?.email || ''}
							placeholder="cedric@nyxta.dev"
							autocomplete="username"
							required
						/>
					</label>
					<label class="field">
						<span class="field-label">Passwort</span>
						<input
							class="field-input"
							type="password"
							name="password"
							placeholder="••••••••••••"
							autocomplete="current-password"
							required
						/>
					</label>
					<button
						type="submit"
						class="btn btn--block"
						class:btn--primary={!data.oidcEnabled}
						class:btn--secondary={data.oidcEnabled}
					>
						{data.oidcEnabled ? 'Lokal anmelden' : 'Anmelden'}
					</button>
				</form>
			{/if}

			<a href="/" class="login-back">Zurück zu nyxta.dev</a>
		</div>
	</div>
</div>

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
		height: 3px;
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

	.login-sep {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		font-size: 12px;
		color: var(--ink-muted);
	}

	.login-sep::before,
	.login-sep::after {
		content: '';
		flex: 1;
		height: 1px;
		background-color: var(--line-hairline);
	}

	.login-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.field-label {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.field-input {
		height: 36px;
		padding: 0 12px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
		font-size: 14px;
		color: var(--ink-primary);
	}

	.field-input:focus {
		outline: none;
		border-color: var(--accent);
	}

	.login-back {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.login-back:hover {
		color: var(--ink-primary);
		text-decoration: underline;
	}
</style>
