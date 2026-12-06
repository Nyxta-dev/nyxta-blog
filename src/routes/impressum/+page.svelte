<script lang="ts">
	let { data } = $props();
	const legal = $derived(data.legal);
	const hasAddress = $derived(Boolean(legal.name && legal.street && legal.city));
</script>

<svelte:head>
	<title>Impressum — nyxta.dev</title>
	<meta name="description" content="Impressum und rechtliche Angaben für nyxta.dev gemäß § 5 DDG und § 18 Abs. 2 MStV." />
</svelte:head>

<div class="wrap legal-shell">
	<article class="legal-col">
		<span class="mono legal-kicker">Rechtliche Angaben</span>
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
					konfiguriert.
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

			<h2>Charakter dieses Angebots</h2>
			<p>
				nyxta.dev ist ein privates, nicht-kommerzielles Technik-Journal ohne Werbung, Affiliate-Links
				oder bezahlte Beiträge.
			</p>

			<h2>Haftung für Inhalte und externe Links</h2>
			<p>
				Alle technischen Anleitungen, Konfigurationsbeispiele und Artikel werden nach bestem Wissen
				erstellt und vor der Veröffentlichung in unserer eigenen Umgebung geprüft. Für die
				Vollständigkeit, Aktualität oder den Einsatz in fremden Produktivsystemen übernehmen wir keine
				Gewähr.
			</p>
			<p>
				Auf Inhalte verlinkter externer Websites haben wir keinen Einfluss; für deren Inhalte sind
				stets die jeweiligen Betreiber verantwortlich. Bei Bekanntwerden von Rechtsverletzungen
				entfernen wir entsprechende Verlinkungen umgehend.
			</p>

			<h2>Datenschutz</h2>
			<p>
				Informationen zum Umgang mit technischen Verbindungsdaten und zum Verzicht auf Cookies und
				Tracking findest du in unserer <a href="/datenschutz">Datenschutzerklärung</a>.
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

	.legal-kicker {
		font-size: 13px;
		color: var(--accent);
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
		font-family: var(--font-ui);
		font-size: 15px;
		line-height: 1.65;
		color: var(--ink-primary);
	}

	a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
