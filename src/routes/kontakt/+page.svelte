<script lang="ts">
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import { copyText } from '#lib/copyCode';

	let { data } = $props();
	let copiedEmail = $state(false);
	let copyError = $state(false);
	let liveAnnouncement = $state('');

	async function copyEmail() {
		if (!data.contact.email) return;
		const ok = await copyText(data.contact.email);
		if (ok) {
			copyError = false;
			copiedEmail = true;
			liveAnnouncement = 'E-Mail-Adresse in die Zwischenablage kopiert.';
			setTimeout(() => (copiedEmail = false), 2000);
		} else {
			copyError = true;
			liveAnnouncement = 'E-Mail-Adresse konnte nicht kopiert werden.';
			setTimeout(() => (copyError = false), 2500);
		}
	}
</script>

<SeoMeta
	title="Kontakt für Fragen zu SIEM und Detection Engineering — nyxta.dev"
	description="Schreibt Cedric und Tom zu euren SIEM-Use-Cases, zu Erkennungsregeln in Elastic oder zur Tabletop-Übung für euer SOC-Team."
	path="/kontakt"
	siteUrl={data.site.url}
/>

<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{liveAnnouncement}</div>

<div class="wrap contact-shell">
	<div class="contact-col">
		<header class="contact-head">
			<h1>Kontakt</h1>
			<p class="contact-deck">
				Welche Meldung kostet euch im SOC am meisten Zeit? Schreibt uns, was eure Regel
				erkennen soll und wann sie einen Fehlalarm auslöst. Wir sind Cedric und Tom und freuen
				uns auch über Fragen und Korrekturen zu unseren Beiträgen.
			</p>
		</header>

		<section class="contact-section" aria-labelledby="channels-heading">
			<h2 id="channels-heading">So erreicht ihr uns</h2>

			{#if data.contact.email}
				<div class="channel-block">
					<span class="channel-label">E-Mail</span>
					<div class="email-box">
						<a href="mailto:{data.contact.email}" class="email-link">{data.contact.email}</a>
						<button type="button" class="copy-btn" onclick={copyEmail}>
							{copyError ? 'Fehler' : copiedEmail ? 'Kopiert' : 'Kopieren'}
						</button>
					</div>
				</div>
			{/if}

			<div class="channel-block">
				<span class="channel-label">LinkedIn</span>
				<ul class="profile-list">
					{#each data.contact.profiles as profile}
						<li class="profile-row">
							<span class="profile-name">{profile.name}</span>
							<a
								href={profile.url}
								target="_blank"
								rel="noopener noreferrer"
								class="profile-link"
							>
								{profile.label}
							</a>
						</li>
					{/each}
				</ul>
			</div>
		</section>

		<section class="contact-section" aria-labelledby="topics-heading">
			<h2 id="topics-heading">Fragen aus der Praxis</h2>
			<dl class="topic-dl">
				<div class="topic-item">
					<dt>SIEM-Use-Cases und Detection Engineering</dt>
					<dd>
						Welche Ereignisse aus Keycloak oder Proxmox helfen euch, eine auffällige Anmeldung
						in Elastic SIEM einzuordnen? Wir tauschen uns gern über Logquellen, Ingest-Pipelines
						und Erkennungsregeln aus.
					</dd>
				</div>
				<div class="topic-item">
					<dt>Tabletop-Übung fürs SOC-Team</dt>
					<dd>
						Wer darf ein Konto sperren, wenn die zuständige Person fehlt? Spielt den Fall
						im Team durch und erzählt uns, wo ihr euch mehr Klarheit gewünscht hättet.
						<a href="/tabletop-uebung">Tabletop-Übung starten (15 Min.)</a>
					</dd>
				</div>
				<div class="topic-item">
					<dt>Feedback zu einem Beitrag</dt>
					<dd>
						Schickt uns den Link und nennt die Stelle, um die es geht. Ein anonymisiertes
						Beispiel reicht. Lasst bitte Namen, Zugangsdaten und interne Logs weg.
					</dd>
				</div>
			</dl>
		</section>

		<p class="contact-note">
			Hinweise zur Verarbeitung von Anfragen per E-Mail stehen in der
			<a href="/datenschutz">Datenschutzerklärung</a>, Angaben zu den Betreibern im
			<a href="/impressum">Impressum</a>.
		</p>
	</div>
</div>

<style>
	.contact-shell {
		padding-top: 56px;
		padding-bottom: 80px;
	}

	.contact-col {
		max-width: var(--prose-max);
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-10);
	}

	.contact-head {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	h1 {
		font-size: 36px;
		font-weight: 600;
		line-height: 1.12;
		letter-spacing: -0.02em;
		color: var(--ink-primary);
	}

	.contact-deck {
		font-size: 16.5px;
		line-height: 1.68;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.contact-section {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	h2 {
		font-size: 20px;
		font-weight: 600;
		line-height: 1.3;
		letter-spacing: -0.015em;
		color: var(--ink-primary);
	}

	.topic-dl {
		margin: 0;
		padding: 0;
	}

	.topic-item {
		padding: var(--space-4) 0;
		border-top: 1px solid var(--line-hairline);
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.topic-item:last-child {
		border-bottom: 1px solid var(--line-hairline);
	}

	.topic-item dt {
		font-size: 14px;
		font-weight: 600;
		line-height: 1.4;
		color: var(--ink-primary);
	}

	.topic-item dd {
		margin: 0;
		font-size: 14px;
		line-height: 1.55;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.channel-block {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.channel-label {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.email-box {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
	}

	.email-link {
		font-size: 14px;
		font-weight: 500;
		color: var(--accent);
		overflow-wrap: anywhere;
	}

	.email-link:hover {
		color: var(--accent-hover);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.copy-btn {
		flex: none;
		height: 32px;
		padding: 0 var(--space-3);
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-primary);
		cursor: pointer;
		transition:
			background-color 140ms var(--ease),
			border-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.copy-btn:hover {
		border-color: var(--accent);
		color: var(--accent);
	}

	.profile-list {
		list-style: none;
		padding: 0;
	}

	.profile-row {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2) var(--space-4);
		padding: var(--space-3) 0;
		border-top: 1px solid var(--line-hairline);
	}

	.profile-row:last-child {
		border-bottom: 1px solid var(--line-hairline);
	}

	.profile-name {
		font-size: 14px;
		font-weight: 500;
		color: var(--ink-primary);
	}

	.profile-link {
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
		overflow-wrap: anywhere;
	}

	.profile-link:hover {
		color: var(--accent-hover);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.contact-note {
		padding-top: var(--space-4);
		border-top: 1px solid var(--line-hairline);
		font-size: 13px;
		line-height: 1.6;
		color: var(--ink-muted);
	}

	.topic-item a {
		display: flex;
		align-items: center;
		width: fit-content;
		min-height: 44px;
		margin-bottom: -8px;
		font-weight: 500;
	}

	.topic-item a,
	.contact-note a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.topic-item a:hover,
	.contact-note a:hover {
		color: var(--accent-hover);
	}
</style>
