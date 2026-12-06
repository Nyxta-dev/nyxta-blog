<script lang="ts">
	let { data } = $props();
</script>

<svelte:head>
	<title>Über — nyxta.dev</title>
	<meta
		name="description"
		content="Über nyxta.dev: Bauprotokolle und technische Notizen von Cedric und Tom rund um selbst gehostete Infrastruktur, Sicherheit und eigene Werkzeuge."
	/>
</svelte:head>

<div class="wrap about-shell">
	<div class="about-col">
		<h1>Über nyxta.dev</h1>
		<div class="prose">
			<p>
				Auf nyxta.dev schreiben Cedric und Tom über Infrastruktur, Sicherheit, Netzwerke und
				eigene kleine Werkzeuge, die aus dem täglichen Betrieb unseres Clusters entstehen.
			</p>
			<p>
				Die Beiträge erscheinen ohne festen Zeitplan — immer dann, wenn ein Aufbau im echten Betrieb
				standgehalten hat und es sich lohnt, die Konfiguration samt Fallstricken sauber aufzuschreiben.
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
				Angaben gemäß § 5 DDG stehen im <a href="/impressum">Impressum</a>, Hinweise zum
				Verzicht auf Tracking und Cookies in der <a href="/datenschutz">Datenschutzerklärung</a>.
			</p>
		</div>
	</div>
</div>

<style>
	.about-shell {
		padding-top: 56px;
		padding-bottom: 80px;
	}

	.about-col {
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

	a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
