<script lang="ts">
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	let { data } = $props();
	const legal = $derived(data.legal);
	const hasAddress = $derived(Boolean(legal.name && legal.street && legal.city));
	const analyticsConfigured = $derived(Boolean(data.analyticsConfigured));
</script>

<SeoMeta
	title="Datenschutz — nyxta.dev"
	description="Datenschutzerklärung für nyxta.dev: keine Cookies für Leser, lokale Schriftarten, selbst gehostete Infrastruktur und datensparsamer Betrieb."
	path="/datenschutz"
	siteUrl={data.site.url}
/>

<div class="wrap legal-shell">
	<article class="legal-col">
		<h1>Datenschutzerklärung</h1>

		<div class="prose">
			<p>
				Kurzfassung: Auf nyxta.dev gibt es keine Werbe-Tracker, keine Drittanbieter-Skripte und für
				reguläre Leserinnen und Leser <strong>keine Cookies</strong>.
				{#if analyticsConfigured}
					Für eine rein aggregierte, datensparsame Reichweitenmessung setzen wir ausschließlich eine
					selbst gehostete, cookiefreie Umami-Instanz über unseren eigenen First-Party-Proxy
					(<code>/stats/</code>) ein und respektieren <code>Do Not Track</code> sowie
					<code>Global Privacy Control</code>.
				{:else}
					Es findet keine Webanalyse statt; es wird kein Cookie-Banner benötigt, weil keine
					einwilligungspflichtigen Dienste geladen werden.
				{/if}
			</p>

			<h2>1. Verantwortlicher</h2>
			{#if hasAddress}
				<address class="legal-address">
					<strong>{legal.name}</strong><br />
					{legal.street}<br />
					{legal.city}{#if legal.country}, {legal.country}{/if}
					{#if legal.email}
						<br />E-Mail: <a href="mailto:{legal.email}">{legal.email}</a>
					{/if}
				</address>
			{:else}
				<p>
					Verantwortlich im Sinne der DSGVO ist der im <a href="/impressum">Impressum</a> genannte
					Betreiber dieser Website.
				</p>
			{/if}

			<h2>2. Hosting, Server-Protokolle und Angriffsschutz</h2>
			<p>
				Diese Website wird selbst gehostet. Eingehende Anfragen erreichen zunächst einen von uns
				betriebenen Reverse-Proxy bei der <strong>Hetzner Online GmbH</strong> (Industriestr. 25,
				91710 Gunzenhausen, Deutschland) und werden von dort verschlüsselt über einen WireGuard-Tunnel
				an unsere eigene Infrastruktur weitergeleitet.
			</p>
			<p>
				Bei jedem Aufruf der Website verarbeitet der Webserver bzw. Reverse-Proxy aus technischen
				Gründen kurzzeitig Verbindungsdaten (IP-Adresse, Zeitstempel, aufgerufene URL,
				HTTP-Statuscode, übertragene Datenmenge und User-Agent). Diese Verarbeitung ist notwendig, um
				die Seite und Dateidownloads auszuliefern und automatisierte Angriffe, Scanner sowie Missbrauch
				über unsere selbst betriebene Web Application Firewall (CrowdSec) abzuwehren.
			</p>
			<p>
				Rechtsgrundlage ist unser berechtigtes Interesse an einem sicheren und stabilen Betrieb der
				Website (Art. 6 Abs. 1 lit. f DSGVO). Eine Auswertung zu Marketing- oder Analysezwecken sowie
				eine Zusammenführung mit anderen Datenquellen finden nicht statt. Kurzfristige Betriebs- und
				Sicherheitsprotokolle werden automatisiert rotiert und gelöscht, sobald sie für Betrieb und
				Angriffserkennung nicht mehr erforderlich sind.
			</p>

			<h2>3. Keine Cookies, lokale Schriftarten &amp; datensparsame Reichweitenmessung</h2>
			<p>
				Beim Lesen, Filtern und Durchsuchen von nyxta.dev sowie beim Herunterladen von Vorlagen werden
				<strong>keine Cookies</strong> gesetzt. Alle verwendeten Schriftarten
				(<code>Montserrat</code> und <code>IBM Plex Mono</code>) werden direkt von unserem eigenen
				Server ausgeliefert — dein Browser baut beim Besuch keine Verbindungen zu externen Font-CDNs,
				Analyse-Anbietern oder sozialen Netzwerken auf.
			</p>
			{#if analyticsConfigured}
				<p>
					<strong>Cookiefreie Reichweitenmessung (Umami, selbst gehostet):</strong> Zur technischen
					Einordnung, welche Beiträge und Bibliotheksbereiche gelesen werden, verwenden wir eine
					selbst gehostete Umami-Instanz über den eigenen Endpunkt <code>/stats/</code>. Dabei werden
					weder Cookies noch <code>localStorage</code>-Kennungen gesetzt und keine Daten an Dritte
					übertragen. Signale wie <code>DNT: 1</code> oder <code>Sec-GPC: 1</code> sowie angemeldete
					Redaktionssitzungen schalten die Erfassung vollständig ab (Rechtsgrundlage: Art. 6 Abs. 1
					lit. f DSGVO).
				</p>
			{/if}
			<p>
				<strong>Suche und Filter:</strong> Filter- und Suchparameter (z. B. <code>?topic=…</code>,
				<code>?mitre=…</code>, <code>?q=…</code>) werden ausschließlich als URL-Parameter verarbeitet,
				um Suchergebnisse teilbar zu machen. Es werden dabei keine personenbezogenen Profile gebildet.
			</p>
			<p>
				<strong>Hell-/Dunkelmodus (localStorage):</strong> Wenn du oben rechts aktiv zwischen hellem
				und dunklem Lesemodus umschaltest, speichert dein Browser lokal unter dem Schlüssel
				<code>nyxta-blog-theme</code> deine Auswahl (<code>light</code> oder <code>dark</code>). Dieser
				Wert bleibt ausschließlich lokal in deinem Browser, wird nicht an den Server übertragen und
				erfolgt allein auf deinen ausdrücklichen Wunsch (§ 25 Abs. 2 Nr. 2 TDDDG).
			</p>

			<h2>4. Externe Links und gekennzeichnete Partnerlinks</h2>
			<p>
				Unsere Inhalte enthalten Links zu externen Dokumentationen, Standards (z. B. MITRE ATT&amp;CK)
				und gegebenenfalls als <strong>„Werbung“</strong> gekennzeichnete Partnerlinks (siehe
				<a href="/partnerhinweise">Partnerhinweise</a>). Erst wenn du aktiv auf einen externen Link
				klickst, verlässt du nyxta.dev; ab diesem Zeitpunkt gilt die Datenschutzerklärung des jeweiligen
				Zielanbieters. Durch <code>Referrer-Policy: strict-origin-when-cross-origin</code> wird dabei
				höchstens der Ursprung (<code>nyxta.dev</code>), nicht aber der vollständige Pfad übertragen.
			</p>

			<h2>5. Redaktionsbereich (/cms)</h2>
			<p>
				Der Bereich unter <code>/cms</code> ist ein geschlossener Zugang ausschließlich für die
				Autorinnen und Autoren dieses Angebots. Erst beim gezielten Aufruf der Anmeldung werden
				technisch notwendige, verschlüsselt übertragene <code>HttpOnly</code>-Cookies
				(<code>nyxta_blog_oidc</code>, <code>nyxta_blog_session</code>) für die Anmeldung über unseren
				eigenen Identitätsdienst gesetzt (§ 25 Abs. 2 Nr. 2 TDDDG, Art. 6 Abs. 1 lit. f DSGVO).
				Normale Besucherinnen und Besucher erhalten diese Cookies zu keinem Zeitpunkt.
			</p>

			<h2>6. Kontaktaufnahme per E-Mail</h2>
			<p>
				Wenn du uns per E-Mail kontaktierst, verwenden wir deine Angaben ausschließlich zur
				Bearbeitung deiner Nachricht (Art. 6 Abs. 1 lit. b bzw. lit. f DSGVO) und löschen sie, sobald
				das Anliegen abgeschlossen ist und keine gesetzlichen Aufbewahrungspflichten entgegenstehen.
			</p>

			<h2>7. Deine Rechte</h2>
			<p>
				Du hast nach der DSGVO das Recht auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung
				(Art. 17), Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20) sowie
				Widerspruch gegen Verarbeitungen auf Grundlage von Art. 6 Abs. 1 lit. f DSGVO (Art. 21).
				Hinweis: Da wir für reguläre Seitenbesuche keine Nutzerkonten und keine personenbezogenen
				Profile betreiben, liegen uns über normale Besuche in der Regel keine personenbezogenen
				Bestandsdaten vor.
			</p>
			<p>
				Zudem hast du das Recht, dich bei einer Datenschutz-Aufsichtsbehörde zu beschweren (Art. 77
				DSGVO), beispielsweise bei der Sächsischen Datenschutz- und Transparenzbeauftragten,
				Devrientstraße 5, 01067 Dresden.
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
