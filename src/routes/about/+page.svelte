<script lang="ts">
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import TextPage from '#lib/components/TextPage.svelte';
	let { data } = $props();
</script>

<SeoMeta
	title="Über — nyxta.dev"
	description="Über nyxta.dev: Wissenssammlung für Security-Spezialisten von Cedric und Tom rund um SIEM, SOC, Erkennungsregeln, Ingest-Pipelines und Sicherheitsprozesse."
	path="/about"
	siteUrl={data.site.url}
/>

<TextPage title="Über nyxta.dev">
	<p>
		Auf nyxta.dev bauen Cedric und Tom eine offene Wissenssammlung für Security-Spezialisten
		auf. Im Mittelpunkt stehen SIEM-Regeln, Ingest-Pipelines, dokumentierte Use Cases,
		Sicherheitsprozesse sowie allgemeine Security-Tipps und Vorlagen aus der eigenen Arbeit.
	</p>
	<p>
		Gute Security lebt vom Austausch. Alle Beiträge enthalten nachvollziehbare Setups,
		vollständige Konfigurationen und die Stolpersteine aus dem Alltag. Wer an ähnlichen Fragen
		arbeitet oder sich im Unternehmen austauschen möchte, erreicht uns direkt über die
		<a href="/kontakt">Kontaktseite</a>.
	</p>
	<h2>Technik hinter diesem Blog</h2>
	<p>
		Statt eines großen CMS läuft auf nyxta.dev eine kompakte Eigenentwicklung in SvelteKit mit
		PostgreSQL, Markdown-Editor, Bild-Upload und Anmeldung über unser bestehendes Keycloak-Realm.
		Der komplette Quellcode liegt offen auf
		<a href={data.site.repoUrl} target="_blank" rel="noopener noreferrer">GitHub</a>.
	</p>
	<h2>Rechtliches</h2>
	<p>
		Angaben gemäß § 5 DDG stehen im <a href="/impressum">Impressum</a>, Hinweise zum Verzicht auf
		Cookies sowie zu unserer selbst gehosteten, cookielosen Reichweitenmessung in der
		<a href="/datenschutz">Datenschutzerklärung</a>.
	</p>
</TextPage>
