<script lang="ts">
	import PageHead from '#lib/components/PageHead.svelte';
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

<div class="wrap axis-page">
	<PageHead
		title="Kontakt"
		deck="Gute Security lebt vom Austausch. Wer an ähnlichen Fragen arbeitet, Feedback zu einem Beitrag hat oder sich im Unternehmen zu SIEM, SOC, Erkennungsregeln und Sicherheitsprozessen austauschen möchte, erreicht uns direkt."
	/>

	<div class="axis-split contact">
		<section aria-labelledby="channels-heading">
			<div class="axis-row channels-head">
				<h2 id="channels-heading" class="axis-body axis-heading">Direkte Wege</h2>
			</div>

			<dl class="channels">
				{#if data.contact.email}
					<div class="axis-row channel">
						<dt class="axis-gutter">E-Mail</dt>
						<dd class="axis-body channel-line">
							<a href="mailto:{data.contact.email}" class="email">{data.contact.email}</a>
							<button type="button" class="btn btn--ghost" onclick={copyEmail}>
								{copyError ? 'Fehler' : copiedEmail ? 'Kopiert' : 'Kopieren'}
							</button>
						</dd>
					</div>
				{/if}

				<div class="axis-row channel">
					<dt class="axis-gutter">LinkedIn</dt>
					{#each data.contact.profiles as profile (profile.url)}
						<dd class="axis-body channel-line">
							<span class="name">{profile.name}</span>
							<a href={profile.url} target="_blank" rel="noopener noreferrer">{profile.label}</a>
						</dd>
					{/each}
				</div>
			</dl>

			<div class="axis-row">
				<p class="axis-body contact-note">
					Hinweise zur Verarbeitung von Anfragen per E-Mail stehen in der
					<a href="/datenschutz">Datenschutzerklärung</a>, Angaben zu den Betreibern im
					<a href="/impressum">Impressum</a>.
				</p>
			</div>
		</section>

		<section class="axis-aside" aria-labelledby="topics-heading">
			<h2 id="topics-heading" class="aside-heading">Wozu man uns schreiben kann</h2>
			<dl class="topics">
				<div>
					<dt>SIEM, SOC &amp; Detection Engineering</dt>
					<dd>
						Erkennungsregeln, Ingest-Pipelines und dokumentierte Use Cases für Elastic (ECE),
						Keycloak und Proxmox
					</dd>
				</div>
				<div>
					<dt>Sicherheitsprozesse &amp; Tabletop-Übungen</dt>
					<dd>
						Austausch mit Teams und Unternehmen zu Abläufen im Security-Alltag, Policy-Vorlagen und
						Incident-Übungen
					</dd>
				</div>
				<div>
					<dt>Beiträge &amp; Ergänzungen</dt>
					<dd>
						Fragen, Korrekturen oder eigene Erfahrungen aus dem Betrieb zu veröffentlichten Artikeln
					</dd>
				</div>
			</dl>
		</section>
	</div>
</div>

<style>
	.contact {
		row-gap: var(--space-10);
		padding-top: var(--space-8);
	}

	.channels-head {
		padding-bottom: var(--space-5);
	}

	dl,
	dd {
		margin: 0;
	}

	.channel {
		row-gap: var(--space-3);
		padding: var(--space-5) 0;
		border-top: 1px solid var(--line-hairline);
	}

	.channel:last-child {
		border-bottom: 1px solid var(--line-hairline);
	}

	.channel-line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-2) var(--space-4);
	}

	.channel-line a,
	.contact-note a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
		overflow-wrap: anywhere;
	}

	.channel-line a:hover,
	.contact-note a:hover {
		color: var(--accent-hover);
	}

	.email {
		font-size: var(--text-xl);
		font-weight: 500;
		text-decoration-thickness: 1px;
	}

	.channel-line a {
		line-height: 1.6;
	}

	.name {
		min-width: 160px;
		font-weight: 500;
	}

	.contact-note {
		max-width: 60ch;
		margin-top: var(--space-5);
		font-size: var(--text-sm);
		line-height: 1.6;
		color: var(--ink-muted);
	}

	.topics > div {
		padding: var(--space-3) 0;
		border-top: 1px solid var(--line-hairline);
		font-size: var(--text-sm);
		line-height: 1.55;
	}

	.topics dt {
		font-weight: 600;
	}

	.topics dd {
		margin-top: var(--space-1);
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	@media (max-width: 720px) {
		.name {
			min-width: 100%;
		}

		.channel-line:not(:last-child) {
			margin-bottom: var(--space-2);
		}
	}
</style>
