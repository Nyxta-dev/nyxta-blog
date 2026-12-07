<script lang="ts">
	import SeoMeta from '#lib/components/SeoMeta.svelte';
</script>

<SeoMeta
	title="Partnerhinweise & Werbekennzeichnung — nyxta.dev"
	description="Transparenzhinweis zu Partner- und Affiliate-Links sowie Werbekennzeichnung auf nyxta.dev."
	path="/partnerhinweise"
/>

<div class="wrap legal-shell">
	<article class="legal-col">
		<h1>Partnerhinweise &amp; Werbekennzeichnung</h1>

		<div class="prose">
			<p>
				Auf nyxta.dev veröffentlichen wir technische Beiträge, Erkennungsregeln, Use Cases, Vorlagen
				und Leitfäden frei zugänglich und ohne Bezahlschranke. Diese Seite erklärt transparent, wie wir
				mit eventuellen Partner- und Affiliate-Links umgehen.
			</p>

			<h2>1. Kennzeichnung direkt am Link</h2>
			<p>
				Jeder Partner- oder Affiliate-Link auf nyxta.dev wird unmittelbar am jeweiligen Link mit dem
				sichtbaren Hinweis <span class="ad-label">Werbung</span> sowie technisch im HTML-Attribut
				<code>rel="noopener noreferrer sponsored"</code> gekennzeichnet. Ungekennzeichnete externe
				Links sind rein redaktionelle Verweise auf Dokumentationen, Projekte oder Standards.
			</p>

			<h2>2. Wie Affiliate-Links funktionieren</h2>
			<p>
				Wenn du über einen als „Werbung“ gekennzeichneten Link ein Produkt oder eine Dienstleistung
				bei einem Partner erwirbst, erhalten wir unter Umständen eine kleine Provision zur Deckung der
				Hosting- und Betriebskosten. Für dich entstehen dadurch keinerlei Mehrkosten.
			</p>

			<h2>3. Redaktionelle Unabhängigkeit</h2>
			<p>
				Technische Bewertungen, Architektur-Entscheidungen, SIEM-Regeln und Empfehlungen entstehen
				ausschließlich aus eigener praktischer Erfahrung. Es gibt keine bezahlten Gastbeiträge, keine
				gekauften Platzierungen und keine Einflussnahme durch Hersteller oder Partner.
			</p>

			<h2>4. Datenschutz bei Partnerlinks</h2>
			<p>
				Auf nyxta.dev selbst werden keine Affiliate-Tracking-Skripte oder Werbe-Cookies geladen. Erst
				mit deinem aktiven Klick auf einen externen Partnerlink rufst du die Website des jeweiligen
				Anbieters auf. Details zur Datenverarbeitung findest du in unserer
				<a href="/datenschutz">Datenschutzerklärung</a> und im <a href="/impressum">Impressum</a>.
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
</style>
