<script lang="ts">
	import { page } from '$app/state';
	import CoverImage from '#lib/components/CoverImage.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import EntryRow from '#lib/components/EntryRow.svelte';
	import PageHead from '#lib/components/PageHead.svelte';
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import WafDiagram from '#lib/components/WafDiagram.svelte';
	import { copyText } from '#lib/copyCode';
	import { allLabel, countLabel, entryChips, entryFacts, gutterLabel } from '#lib/entries';

	let { data } = $props();
	let copiedRss = $state(false);
	let rssError = $state(false);
	let liveAnnouncement = $state('');
	let searchQuery = $derived(data.initialQuery);

	const rssUrl = $derived(`${data.site.url.replace(/\/+$/, '')}/rss.xml`);

	const needle = $derived(searchQuery.trim().toLowerCase());
	const isFiltered = $derived(Boolean(data.activeTopic || data.activeTag));
	const entries = $derived(data.lead ? [data.lead, ...data.archive] : []);
	const shown = $derived(
		needle
			? entries.filter((p) =>
					[p.title, p.excerpt, p.topic, p.author_name, ...(p.tags ?? [])].some((text) =>
						text.toLowerCase().includes(needle)
					)
				)
			: entries
	);
	/** Posts are the only visible section until others are switched on in the CMS. */
	const onlyPosts = $derived(data.sections.every((s) => s.type === 'beitrag'));
	const nouns = $derived<[string, string]>(
		onlyPosts ? ['Beitrag', 'Beiträge'] : ['Inhalt', 'Inhalte']
	);
	const count = $derived(countLabel(shown.length, data.totalPublished, true, ...nouns));
	const showSearch = $derived(data.totalPublished >= 2 || Boolean(data.initialQuery));

	async function copyRss() {
		const ok = await copyText(rssUrl);
		if (ok) {
			rssError = false;
			copiedRss = true;
			liveAnnouncement = 'RSS-Feed-Adresse in die Zwischenablage kopiert.';
			setTimeout(() => (copiedRss = false), 2000);
		} else {
			rssError = true;
			liveAnnouncement = 'RSS-Adresse konnte nicht kopiert werden.';
			setTimeout(() => (rssError = false), 2500);
		}
	}
</script>

<svelte:head>
	{#if !page.url.search}
		<link rel="alternate" type="text/markdown" title="nyxta.dev als Markdown" href="/llms.txt" />
	{/if}
</svelte:head>

<SeoMeta
	title={data.activeTag
		? `${data.activeTag} — nyxta.dev`
		: data.activeTopic
			? `${data.activeTopic} — nyxta.dev`
			: 'nyxta.dev — Wissenssammlung für Security-Spezialisten'}
	description="Wissenssammlung für Security-Spezialisten von Cedric und Tom: SIEM-Regeln, Ingest-Pipelines, Use Cases, Security-Tipps, Sicherheitsprozesse und Vorlagen."
	path="/"
	siteUrl={data.site.url}
/>

<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{liveAnnouncement}</div>

<div class="wrap axis-page">
	<PageHead
		title="Wissenssammlung für Security-Spezialisten"
		deck="Gute Security lebt vom Austausch. Auf nyxta.dev teilen wir unser Wissen zu SIEM, SOC, Erkennungsregeln und Sicherheitsprozessen – offen für Teams und Unternehmen, die an denselben Fragen arbeiten."
	>
		<ul class="facts head-links">
			{#if data.sections.length === 1}
				<li><a href={data.sections[0].path}>{allLabel(data.sections[0])}</a></li>
			{/if}
			<li><a href="/about">Über nyxta.dev</a></li>
			<li><a href="/kontakt">Kontakt</a></li>
		</ul>
	</PageHead>

	<div class="axis-split front" id="themen">
		<section aria-labelledby="index-heading">
			<div class="axis-row index-head">
				<p class="axis-gutter" role="status">
					{#if needle || isFiltered}
						<span class="sr-only">{count.text}</span>
						<span class="axis-value" aria-hidden="true">{count.value}</span>
						<span class="axis-note" aria-hidden="true">{count.noun}</span>
					{/if}
				</p>
				<div class="axis-body index-bar">
					<h2 id="index-heading">
						{#if needle}
							Suche: „{searchQuery.trim()}“
						{:else if data.activeTopic && data.activeTag}
							Thema: {data.activeTopic}, Tag: {data.activeTag}
						{:else if data.activeTopic}
							Thema: {data.activeTopic}
						{:else if data.activeTag}
							Tag: {data.activeTag}
						{:else}
							{onlyPosts ? 'Neueste Beiträge' : 'Alle Inhalte'}
						{/if}
					</h2>
					{#if needle}
						<button type="button" class="clear" onclick={() => (searchQuery = '')}>
							Suche zurücksetzen
						</button>
					{:else if isFiltered}
						<a href="/#themen" class="clear">Filter aufheben</a>
					{/if}

					{#if showSearch}
						<form class="index-search" method="GET" action="/#themen" role="search">
							{#if data.activeTopic}
								<input type="hidden" name="topic" value={data.activeTopic} />
							{/if}
							{#if data.activeTag}
								<input type="hidden" name="tag" value={data.activeTag} />
							{/if}
							<label class="sr-only" for="blog-search">{nouns[1]} durchsuchen</label>
							<input
								id="blog-search"
								type="search"
								name="q"
								bind:value={searchQuery}
								placeholder="{nouns[1]} durchsuchen …"
							/>
						</form>
					{/if}
				</div>
			</div>

			{#if data.topics.length > 1}
				<ul class="chip-row topic-chips" aria-label="Themenfilter">
					<li>
						<a
							href="/#themen"
							class="label-chip"
							class:label-chip--accent={!isFiltered}
							aria-current={!isFiltered ? 'page' : undefined}
						>
							Alle ({data.totalPublished})
						</a>
					</li>
					{#each data.topics as item (item.topic)}
						<li>
							<a
								href="/?topic={encodeURIComponent(item.topic)}#themen"
								class="label-chip"
								class:label-chip--accent={data.activeTopic === item.topic}
								aria-current={data.activeTopic === item.topic ? 'page' : undefined}
							>
								{item.topic} ({item.count})
							</a>
						</li>
					{/each}
				</ul>
			{/if}

			{#if !data.lead}
				<EmptyState
					title={data.activeTag
						? `Keine ${nouns[1]} mit Tag „${data.activeTag}“`
						: data.activeTopic
							? `Keine ${nouns[1]} im Thema „${data.activeTopic}“`
							: `Noch keine ${nouns[1]} veröffentlicht`}
					text={isFiltered
						? 'Für diesen Filter liegt aktuell nichts Veröffentlichtes vor.'
						: 'Hier erscheinen bald die ersten Beiträge zu SIEM-Regeln, Ingest-Pipelines, Use Cases, Security-Tipps und Sicherheitsprozessen.'}
				>
					{#if isFiltered}
						<a href="/#themen" class="btn btn--primary">Alle {nouns[1]} zeigen</a>
					{/if}
					{#if data.session}
						<a href="/cms" class="btn btn--secondary">Zur Redaktion</a>
					{/if}
				</EmptyState>
			{:else if shown.length === 0}
				<EmptyState
					title="Keine Treffer"
					text="Für „{searchQuery.trim()}“ gibt es hier nichts. Die Suche über die ganze Bibliothek durchsucht auch den Volltext."
				>
					<a href="/suche?q={encodeURIComponent(searchQuery.trim())}" class="btn btn--primary">
						Im Volltext suchen
					</a>
				</EmptyState>
			{:else}
				<ol class="plain-list">
					{#each shown as post, i (post.id)}
						{@const isLead = i === 0 && !needle && !isFiltered}
						{@const isWaf = post.slug === 'crowdsec-waf-hetzner-proxy-wireguard'}
						<EntryRow
							level={3}
							variant={isLead ? 'lead' : 'default'}
							gutter={gutterLabel(post)}
							title={post.title}
							href={post.url}
							excerpt={post.excerpt}
							facts={entryFacts(post, '/', { anchor: '#themen' })}
							chips={entryChips(post, '/', '#themen')}
							children={isLead && (post.cover_image || isWaf) ? cover : undefined}
						/>
						{#snippet cover()}
							<figure class:diagram={!post.cover_image}>
								{#if post.cover_image}
									<CoverImage
										src={post.cover_image}
										alt={post.cover_caption || post.title}
										drawing={data.lead?.coverIsDrawing ?? false}
										priority
									/>
								{:else}
									<WafDiagram />
								{/if}
								{#if post.cover_caption}
									<figcaption>{post.cover_caption}</figcaption>
								{/if}
							</figure>
						{/snippet}
					{/each}
				</ol>
				{#if entries.length === 1 && !isFiltered}
					<div class="axis-row rhythm-note">
						<p class="axis-body">
							Weitere Beiträge erscheinen unregelmäßig — am einfachsten per
							<a href="#rss">RSS-Feed</a> verfolgen.
						</p>
					</div>
				{/if}
			{/if}
		</section>

		<aside class="axis-aside front-aside" aria-label="Bereiche, Themen, RSS und Markdown-Zugang">
			{#if data.sections.length > 1}
				<nav aria-labelledby="sections-heading">
					<h2 id="sections-heading">Bereiche</h2>
					<ul class="plain-list">
						{#each data.sections as sec (sec.type)}
							<li>
								<a href={sec.path} class="dir-row">
									<span>{sec.label}</span>
									<span class="dir-count">{sec.count}</span>
								</a>
							</li>
						{/each}
					</ul>
				</nav>
			{/if}

			{#if data.topics.length > 1}
				<nav class="aside-topics" aria-labelledby="topics-heading">
					<h2 id="topics-heading">Themen</h2>
					<ul class="plain-list">
						<li>
							<a
								href="/#themen"
								class="dir-row"
								class:dir-row--active={!isFiltered}
								aria-current={!isFiltered ? 'page' : undefined}
							>
								<span>Alle {nouns[1]}</span>
								<span class="dir-count">{data.totalPublished}</span>
							</a>
						</li>
						{#each data.topics as item (item.topic)}
							<li>
								<a
									href="/?topic={encodeURIComponent(item.topic)}#themen"
									class="dir-row"
									class:dir-row--active={data.activeTopic === item.topic}
									aria-current={data.activeTopic === item.topic ? 'page' : undefined}
								>
									<span>{item.topic}</span>
									<span class="dir-count">{item.count}</span>
								</a>
							</li>
						{/each}
					</ul>
				</nav>
			{/if}

			{#if data.tags.length > 0}
				<nav aria-labelledby="tags-heading">
					<h2 id="tags-heading">Tags</h2>
					<ul class="chip-row">
						{#each data.tags as item (item.tag)}
							{@const isActive = data.activeTag.toLowerCase() === item.tag.toLowerCase()}
							<li>
								<a
									href="/?tag={encodeURIComponent(item.tag)}#themen"
									class="label-chip"
									class:label-chip--accent={isActive}
									aria-current={isActive ? 'page' : undefined}
								>
									{item.tag} <span class="dir-count">{item.count}</span>
								</a>
							</li>
						{/each}
					</ul>
				</nav>
			{/if}

			<section id="rss" aria-labelledby="rss-heading">
				<h2 id="rss-heading">Abonnieren per RSS</h2>
				<p>Neue Beiträge direkt im Feedreader — ohne Tracking und ohne E-Mail-Verteiler.</p>
				<div class="aside-actions">
					<a href="/rss.xml" class="btn btn--ghost">RSS-Feed</a>
					<button type="button" class="btn btn--ghost" title={rssUrl} onclick={copyRss}>
						{rssError ? 'Fehler' : copiedRss ? 'Adresse kopiert' : 'Adresse kopieren'}
					</button>
				</div>
			</section>

			<section aria-labelledby="markdown-heading">
				<h2 id="markdown-heading">Direkt als Markdown</h2>
				<p>Alle Beiträge stehen auch als reines Markdown für Skripte und KI-Agenten bereit.</p>
				<div class="aside-actions">
					<a href="/llms.txt" class="btn btn--ghost">llms.txt</a>
					<a href="/llms-full.txt" class="btn btn--ghost">llms-full.txt</a>
				</div>
			</section>
		</aside>
	</div>
</div>

<style>
	.head-links {
		margin-top: var(--space-3);
	}

	.head-links a {
		color: var(--accent);
	}

	.front {
		padding-top: var(--space-8);
		scroll-margin-top: 0;
	}

	.index-head {
		padding-bottom: var(--space-5);
	}

	.index-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-2) var(--space-4);
	}

	#index-heading {
		font-size: var(--text-xl);
		font-weight: 600;
		line-height: 1.3;
		letter-spacing: -0.015em;
	}

	.clear {
		min-height: 24px;
		padding: 0;
		border: 0;
		background: none;
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--accent);
		cursor: pointer;
	}

	.clear:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.index-search {
		flex: 0 1 240px;
		margin-left: auto;
	}

	.index-search input[type='search'] {
		width: 100%;
		height: 36px;
		padding: 0 var(--space-3);
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: var(--text-sm);
		color: var(--ink-primary);
	}

	.index-search input::placeholder {
		color: var(--ink-muted);
		opacity: 1;
	}

	/* On wide screens the topics stand in the right column. */
	.topic-chips {
		display: none;
	}

	/* The wide diagram scrolls sideways on phones, so the link of the row must not cover it. */
	.diagram {
		position: relative;
		z-index: 1;
	}

	figcaption {
		margin-top: var(--space-2);
		font-size: var(--text-xs);
		line-height: 1.5;
		color: var(--ink-muted);
	}

	.rhythm-note {
		padding-top: var(--space-5);
		border-top: 1px solid var(--line-hairline);
		font-size: var(--text-sm);
		line-height: 1.6;
		color: var(--ink-muted);
	}

	.rhythm-note a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.front-aside {
		display: flex;
		flex-direction: column;
		gap: var(--space-10);
	}

	.front-aside h2 {
		margin-bottom: var(--space-2);
		font-size: var(--text-md);
		font-weight: 600;
		line-height: 1.4;
	}

	.front-aside p {
		font-size: var(--text-sm);
		line-height: 1.55;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.dir-row {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		min-height: 36px;
		border-top: 1px solid var(--line-hairline);
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.dir-row:hover {
		color: var(--ink-primary);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.dir-row--active,
	.dir-row--active:hover {
		color: var(--accent);
	}

	/* Same mark as in the table of contents. It stands outside, so the text keeps its edge. */
	.dir-row--active::before {
		content: '';
		position: absolute;
		inset: -1px auto -1px calc(-1 * var(--space-4));
		width: 2px;
		background-color: var(--accent);
	}

	.dir-count {
		font-variant-numeric: tabular-nums;
		color: var(--ink-muted);
	}

	.dir-row--active .dir-count,
	.label-chip--accent .dir-count {
		color: inherit;
	}

	.front-aside .chip-row {
		padding-top: var(--space-1);
	}

	.aside-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-3);
	}

	@media (max-width: 960px) {
		.front {
			row-gap: var(--space-10);
		}

		.topic-chips {
			display: flex;
			padding-bottom: var(--space-5);
		}

		.aside-topics {
			display: none;
		}

		.front-aside {
			padding-top: var(--space-8);
			border-top: 1px solid var(--line-hairline);
		}
	}

	@media (min-width: 721px) and (max-width: 960px) {
		.topic-chips {
			padding-left: var(--axis);
		}
	}

	@media (max-width: 720px) {
		.index-search {
			flex: 1 1 100%;
		}
	}

	/* iOS zooms into fields with text below 16px. */
	@media (hover: none), (pointer: coarse) {
		.index-search input[type='search'] {
			height: 44px;
			font-size: 16px;
		}

		.dir-row {
			min-height: 44px;
		}
	}
</style>
