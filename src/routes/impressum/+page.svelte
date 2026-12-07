<script lang="ts">
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	let { data } = $props();
	const legal = $derived(data.legal);
	const hasAddress = $derived(Boolean(legal.name && legal.street && legal.city));
</script>

<SeoMeta
	title="Impressum — nyxta.dev"
	description="Impressum und rechtliche Angaben für nyxta.dev gemäß § 5 DDG und § 18 Abs. 2 MStV."
	path="/impressum"
	siteUrl={data.site.url}
/>

<div class="wrap legal-shell">
	<article class="legal-col">
		<h1>Impressum</h1>

		<div class="prose">
			<h2>Angaben gemäß § 5 DDG</h2>
			{#if hasAddress}
				<address class="legal-address">
					<strong>{legal.name}</strong><br />
					{legal.street}<br />
					{legal.city}<br />
					{#if legal.country}{legal.country}{/if}
				</address>
			{:else}
				<p>
					Die Betreiberangaben werden über die Umgebungsvariablen <code>IMPRINT_NAME</code>,
					<code>IMPRINT_STREET</code>, <code>IMPRINT_CITY</code> und <code>IMPRINT_EMAIL</code>
					konfiguriert und liegen bewusst nicht im öffentlichen Repository.
				</p>
			{/if}

			{#if legal.email || legal.phone}
				<h2>Kontakt</h2>
				<p>
					{#if legal.email}
						E-Mail: <a href="mailto:{legal.email}">{legal.email}</a>
					{/if}
					{#if legal.email && legal.phone}<br />{/if}
					{#if legal.phone}
						Telefon: {legal.phone}
					{/if}
				</p>
			{/if}

			{#if hasAddress}
				<h2>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
				<address class="legal-address">
					{legal.name}<br />
					{legal.street}<br />
					{legal.city}
				</address>
			{/if}

			<h2>Charakter dieses Angebots &amp; Partnerhinweise</h2>
			<p>
				nyxta.dev ist eine unabhängige technische Wissenssammlung und Bibliothek (Beiträge, Glossar,
				Use Cases, Erkennungsregeln, Vorlagen und Leitfäden). Sofern einzelne Empfehlungen oder
				Weiterleitungen als Partner- bzw. Affiliate-Links eingebunden werden, sind diese direkt am
				Link deutlich mit <strong>„Werbung“</strong> gekennzeichnet. Weitere Details finden sich in
				unseren <a href="/partnerhinweise">Partnerhinweisen</a>.
			</p>

			<h2>Keine Rechtsberatung &amp; Haftung für Inhalte</h2>
			<p>
				Alle technischen Anleitungen, Erkennungsregeln, Vorlagen und Compliance-Beiträge werden nach
				bestem Wissen erstellt und regelmäßig geprüft (sichtbar über das Feld „Zuletzt geprüft am“).
				Sie stellen ausdrücklich <strong>keine Rechtsberatung</strong> dar. Für Vollständigkeit,
				Aktualität oder den produktiven Einsatz in fremden Systemen übernehmen wir keine Gewähr.
			</p>
			<p>
				Auf Inhalte verlinkter externer Websites haben wir keinen Einfluss; für deren Inhalte sind
				stets die jeweiligen Betreiber verantwortlich. Bei Bekanntwerden von Rechtsverletzungen
				entfernen wir entsprechende Verlinkungen umgehend.
			</p>

			<h2>Urheberrecht &amp; offene Lizenzen</h2>
			<p>
				Jeder veröffentlichte Inhalt nennt im Seitenfuß seine geltende Lizenz — standardmäßig
				<code>CC-BY-SA-4.0</code> für Texte und Vorlagen sowie <code>Apache-2.0</code> für
				Erkennungsregeln, sofern am jeweiligen Inhalt nichts Abweichendes angegeben ist.
			</p>

			<h2>Datenschutz</h2>
			<p>
				Informationen zum Umgang mit technischen Verbindungsdaten, zum Verzicht auf Cookies sowie zur
				selbst gehosteten, cookielosen Reichweitenmessung findest du in unserer
				<a href="/datenschutz">Datenschutzerklärung</a>.
			</p>
		</div>
	</article>
</div>

<style>
	.legal-shell {
		padding-top: 56px;
		padding-bottom: 80px;
	}

	.legal-col {
		max-width: var(--prose-max);
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	h1 {
		font-size: 36px;
		font-weight: 600;
		letter-spacing: -0.02em;
	}

	.legal-address {
		font-style: normal;
		margin: 0 0 1.25em;
		padding: 16px 20px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		font-family: var(--font-display);
		font-size: 15px;
		line-height: 1.65;
		color: var(--ink-primary);
	}

	a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
