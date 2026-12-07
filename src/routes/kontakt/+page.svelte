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
	title="Kontakt — nyxta.dev"
	description="Kontakt zu Cedric und Tom auf nyxta.dev: fachlicher Austausch zu SIEM, SOC, Erkennungsregeln, Ingest-Pipelines und Sicherheitsprozessen für Teams und Unternehmen."
	path="/kontakt"
	siteUrl={data.site.url}
/>

<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{liveAnnouncement}</div>

<div class="wrap contact-shell">
	<div class="contact-col">
		<header class="contact-head">
			<h1>Kontakt</h1>
			<p class="contact-deck">
				Gute Security lebt vom Austausch. Wer an ähnlichen Fragen arbeitet, Feedback zu einem
				Beitrag hat oder sich im Unternehmen zu SIEM, SOC, Erkennungsregeln und
				Sicherheitsprozessen austauschen möchte, erreicht uns direkt.
			</p>
		</header>

		<section class="contact-section" aria-labelledby="topics-heading">
			<h2 id="topics-heading">Wozu man uns schreiben kann</h2>
			<dl class="topic-dl">
				<div class="topic-item">
					<dt>SIEM, SOC &amp; Detection Engineering</dt>
					<dd>
						Erkennungsregeln, Ingest-Pipelines und dokumentierte Use Cases für Elastic (ECE),
						Keycloak und Proxmox
					</dd>
				</div>
				<div class="topic-item">
					<dt>Sicherheitsprozesse &amp; Tabletop-Übungen</dt>
					<dd>
						Austausch mit Teams und Unternehmen zu Abläufen im Security-Alltag, Policy-Vorlagen und
						Incident-Übungen
					</dd>
				</div>
				<div class="topic-item">
					<dt>Beiträge &amp; Ergänzungen</dt>
					<dd>
						Fragen, Korrekturen oder eigene Erfahrungen aus dem Betrieb zu veröffentlichten Artikeln
					</dd>
				</div>
			</dl>
		</section>

		<section class="contact-section" aria-labelledby="channels-heading">
			<h2 id="channels-heading">Direkte Wege</h2>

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

	.contact-note a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.contact-note a:hover {
		color: var(--accent-hover);
	}
</style>
