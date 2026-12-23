<script lang="ts">
	import { page } from '$app/state';
	import CoverImage from '#lib/components/CoverImage.svelte';
	import WafDiagram from '#lib/components/WafDiagram.svelte';
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import { copyText } from '#lib/copyCode';
	import { formatGermanDate, formatIssueNumber } from '#lib/slug';

	let { data } = $props();
	let copiedRss = $state(false);
	let rssError = $state(false);
	let liveAnnouncement = $state('');
	let searchQuery = $state('');

	$effect(() => {
		searchQuery = data.initialQuery || '';
	});

	const rssUrl = $derived(`${data.site.url.replace(/\/+$/, '')}/rss.xml`);
	const hasLeadVisual = $derived(
		Boolean(
			data.lead &&
				(data.lead.cover_image || data.lead.slug === 'crowdsec-waf-hetzner-proxy-wireguard')
		)
	);

	const normalizedQuery = $derived(searchQuery.trim().toLowerCase());
	const allVisiblePosts = $derived(data.lead ? [data.lead, ...data.archive] : []);
	const totalVisible = $derived(allVisiblePosts.length);
	const filteredArchive = $derived.by(() => {
		if (!normalizedQuery) return data.archive;
		return allVisiblePosts.filter(
			(p) =>
				p.title.toLowerCase().includes(normalizedQuery) ||
				p.excerpt.toLowerCase().includes(normalizedQuery) ||
				p.topic.toLowerCase().includes(normalizedQuery) ||
				p.author_name.toLowerCase().includes(normalizedQuery) ||
				(p.tags ?? []).some((t) => t.toLowerCase().includes(normalizedQuery))
		);
	});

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
			: 'nyxta.dev — SOC und SIEM in der Praxis'}
	description="Was ist ein SIEM? Wie prüft ein SOC-Team eine verdächtige Anmeldung? Cedric und Tom erklären die Aufgaben im SOC und laden zur Tabletop-Übung ein."
	path="/"
	siteUrl={data.site.url}
/>

<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{liveAnnouncement}</div>

<div class="wrap">
	<section class="intro" aria-labelledby="front-heading">
		<div class="intro-main">
			<h1 id="front-heading" class="intro-title">Wissenssammlung für Security-Spezialisten</h1>
			<p class="intro-deck">
				Ein SIEM sammelt und verknüpft Ereignisse aus verschiedenen Systemen. Das SOC-Team
				prüft, ob hinter einem Alarm ein Sicherheitsvorfall steckt. Wir zeigen, wie beides
				im Alltag zusammenspielt.
			</p>
			<div class="intro-facts">
				<a href="/suche" class="intro-link">Suche &amp; Filter</a>
				<span class="fact-sep" aria-hidden="true">·</span>
				<a href="/about" class="intro-link">Über nyxta.dev</a>
				<span class="fact-sep" aria-hidden="true">·</span>
				<a href="/kontakt" class="intro-link">Kontakt</a>
			</div>
		</div>

		<div class="intro-scope">
			<h2 class="scope-heading">Direkt einsteigen</h2>
			<ul class="section-dir-list">
				{#each data.sections as sec (sec.type)}
					<li class="section-dir-item">
						<a href={sec.path} class="section-dir-link">
							<span class="section-dir-label">{sec.label}</span>
							<span class="tabular section-dir-count">{sec.count}</span>
						</a>
					</li>
				{/each}
				{#each data.socLinks as link}
					<li class="section-dir-item">
						<a href={link.href} class="section-dir-link">
							<span class="section-dir-label">{link.label}</span>
							<span class="entry-arrow" aria-hidden="true">→</span>
						</a>
					</li>
				{/each}
				<li class="section-dir-item">
					<a href="/tabletop-uebung" class="section-dir-link exercise-link">
						<span class="section-dir-label">Tabletop-Übung fürs SOC</span>
						<span class="section-dir-count">15 Min.</span>
					</a>
				</li>
			</ul>
		</div>
	</section>

	<hr class="section-rule" />

	<section class="editorial-grid" id="themen">
		<div class="index-col">
			{#if data.activeTopic || data.activeTag}
				<div class="filter-banner" role="region" aria-label="Aktiver Filter">
					<span>
						{#if data.activeTopic && data.activeTag}
							Gefiltert nach Thema <strong>„{data.activeTopic}“</strong> &amp; Tag
							<strong>„{data.activeTag}“</strong>
						{:else if data.activeTag}
							Gefiltert nach Tag <strong>„{data.activeTag}“</strong>
						{:else}
							Gefiltert nach Thema <strong>„{data.activeTopic}“</strong>
						{/if}
					</span>
					<a href="/" class="filter-clear">Filter aufheben</a>
				</div>
			{/if}

			{#if data.topics.length > 0}
				<div class="mobile-topics" aria-label="Themenfilter">
					<a
						href="/"
						class="topic-tag"
						class:topic-tag--active={!data.activeTopic && !data.activeTag}
						aria-current={!data.activeTopic && !data.activeTag ? 'page' : undefined}
					>
						Alle ({data.totalPublished})
					</a>
					{#each data.topics as item}
						<a
							href="/?topic={encodeURIComponent(item.topic)}"
							class="topic-tag"
							class:topic-tag--active={data.activeTopic === item.topic}
							aria-current={data.activeTopic === item.topic ? 'page' : undefined}
						>
							{item.topic} ({item.count})
						</a>
					{/each}
				</div>
			{/if}

			<div class="index-head">
				<div class="index-head-left">
					<h2>
						{#if normalizedQuery}
							Suche: „{searchQuery.trim()}“
						{:else if data.activeTag}
							Tag: {data.activeTag}
						{:else if data.activeTopic}
							Thema: {data.activeTopic}
						{:else}
							Beiträge
						{/if}
					</h2>
					<span class="tabular index-count">
						{#if normalizedQuery}
							{filteredArchive.length} Treffer
						{:else}
							{totalVisible}
							{totalVisible === 1 ? 'Beitrag' : 'Beiträge'}
						{/if}
					</span>
				</div>

				{#if showSearch}
					<form class="index-search-form" method="GET" action="/#themen">
						{#if data.activeTopic}
							<input type="hidden" name="topic" value={data.activeTopic} />
						{/if}
						{#if data.activeTag}
							<input type="hidden" name="tag" value={data.activeTag} />
						{/if}
						<label class="sr-only" for="blog-search">Beiträge durchsuchen</label>
						<input
							id="blog-search"
							type="search"
							name="q"
							class="index-search"
							bind:value={searchQuery}
							placeholder="Beiträge durchsuchen …"
						/>
					</form>
				{/if}
			</div>

			{#if !data.lead}
				<div class="empty-front">
					<h3>
						{data.activeTag
							? `Keine Beiträge mit Tag „${data.activeTag}“`
							: data.activeTopic
								? `Keine Beiträge im Thema „${data.activeTopic}“`
								: 'Noch keine Beiträge veröffentlicht'}
					</h3>
					<p class="featured-deck">
						{#if data.activeTag || data.activeTopic}
							Für diesen Filter liegt aktuell kein veröffentlichter Beitrag vor.
						{:else}
							Hier erscheinen bald die ersten Beiträge zu SIEM-Regeln, Ingest-Pipelines, Use Cases,
							Security-Tipps und Sicherheitsprozessen.
						{/if}
					</p>
					<div class="empty-actions">
						{#if data.activeTopic || data.activeTag}
							<a href="/" class="btn btn--primary">Alle Beiträge zeigen</a>
						{/if}
						{#if data.session}
							<a href="/cms" class="btn btn--secondary">Zur Redaktion</a>
						{/if}
					</div>
				</div>
			{:else if normalizedQuery}
				{#if filteredArchive.length > 0}
					<ol class="issue-list">
						{#each filteredArchive as post (post.id)}
							<li class="issue-row">
								<div class="issue-gutter mono">{formatIssueNumber(post.issue_number)}</div>
								<div class="issue-content">
									<h3 class="issue-title">
										<a href={post.url}>{post.title}</a>
									</h3>
									{#if post.excerpt}
										<p class="issue-excerpt">{post.excerpt}</p>
									{/if}
									<div class="issue-meta">
										<span class="mono issue-inline-num">
											{formatIssueNumber(post.issue_number)}
										</span>
										<a href="/?topic={encodeURIComponent(post.topic)}" class="topic-tag">
											{post.topic}
										</a>
										{#if post.tags && post.tags.length > 0}
											{#each post.tags as tag (tag)}
												<a href="/?tag={encodeURIComponent(tag)}#themen" class="label-chip">
													{tag}
												</a>
											{/each}
										{/if}
										<span class="byline-author">{post.author_name}</span>
										<time class="mono byline-date" datetime={post.published_at || ''}>
											{formatGermanDate(post.published_at)}
										</time>
										<span class="byline-read">{post.readingMinutes} Min.</span>
									</div>
								</div>
							</li>
						{/each}
					</ol>
				{:else}
					<div class="single-issue-note">
						<p>
							Keine Beiträge für „{searchQuery.trim()}“ gefunden.
							<button type="button" class="inline-reset-btn" onclick={() => (searchQuery = '')}>
								Suche zurücksetzen
							</button>
						</p>
					</div>
				{/if}
			{:else}
				<article class="featured-issue" aria-label="Aktueller Beitrag">
					<div class="issue-gutter mono">{formatIssueNumber(data.lead.issue_number)}</div>
					<div class="featured-body">
						<h3 class="featured-title">
							<a href={data.lead.url}>{data.lead.title}</a>
						</h3>

						{#if data.lead.excerpt}
							<p class="featured-deck">{data.lead.excerpt}</p>
						{/if}

						<div class="issue-meta">
							<span class="mono issue-inline-num">
								{formatIssueNumber(data.lead.issue_number)}
							</span>
							<a href="/?topic={encodeURIComponent(data.lead.topic)}" class="topic-tag">
								{data.lead.topic}
							</a>
							{#if data.lead.tags && data.lead.tags.length > 0}
								{#each data.lead.tags as tag (tag)}
									<a href="/?tag={encodeURIComponent(tag)}#themen" class="label-chip">
										{tag}
									</a>
								{/each}
							{/if}
							<span class="byline-author">{data.lead.author_name}</span>
							<time class="mono byline-date" datetime={data.lead.published_at || ''}>
								{formatGermanDate(data.lead.published_at)}
							</time>
							<span class="byline-read">{data.lead.readingMinutes} Min. Lesezeit</span>
						</div>

						{#if hasLeadVisual}
							<figure class="featured-figure">
								{#if data.lead.cover_image}
									<a
										href={data.lead.url}
										class="featured-figure-link"
										aria-label="{data.lead.title} öffnen"
									>
										<CoverImage
											src={data.lead.cover_image}
											alt={data.lead.cover_caption || data.lead.title}
											drawing={data.lead.coverIsDrawing}
											priority
										/>
									</a>
								{:else}
									<WafDiagram />
								{/if}
								{#if data.lead.cover_caption}
									<figcaption class="featured-caption">{data.lead.cover_caption}</figcaption>
								{/if}
							</figure>
						{/if}

						<div class="featured-actions">
							<a href={data.lead.url} class="btn btn--secondary">Beitrag lesen</a>
						</div>
					</div>
				</article>

				{#if data.archive.length > 0}
					<ol class="issue-list">
						{#each data.archive as post (post.id)}
							<li class="issue-row">
								<div class="issue-gutter mono">{formatIssueNumber(post.issue_number)}</div>
								<div class="issue-content">
									<h3 class="issue-title">
										<a href={post.url}>{post.title}</a>
									</h3>
									{#if post.excerpt}
										<p class="issue-excerpt">{post.excerpt}</p>
									{/if}
									<div class="issue-meta">
										<span class="mono issue-inline-num">
											{formatIssueNumber(post.issue_number)}
										</span>
										<a href="/?topic={encodeURIComponent(post.topic)}" class="topic-tag">
											{post.topic}
										</a>
										{#if post.tags && post.tags.length > 0}
											{#each post.tags as tag (tag)}
												<a href="/?tag={encodeURIComponent(tag)}#themen" class="label-chip">
													{tag}
												</a>
											{/each}
										{/if}
										<span class="byline-author">{post.author_name}</span>
										<time class="mono byline-date" datetime={post.published_at || ''}>
											{formatGermanDate(post.published_at)}
										</time>
										<span class="byline-read">{post.readingMinutes} Min.</span>
									</div>
								</div>
							</li>
						{/each}
					</ol>
				{:else}
					<div class="single-issue-note">
						<p>
							Weitere Beiträge erscheinen unregelmäßig — am einfachsten per
							<a href="#rss">RSS-Feed</a> verfolgen.
						</p>
					</div>
				{/if}
			{/if}
		</div>

		<aside class="colophon-col" aria-label="Themenfilter, RSS und Markdown-Zugang">
			<div class="aside-block aside-topics-desktop">
				<h2 class="aside-heading">Themen</h2>
				<ul class="topic-list">
					<li>
						<a
							href="/"
							class="topic-row"
							class:topic-row--active={!data.activeTopic && !data.activeTag}
							aria-current={!data.activeTopic && !data.activeTag ? 'page' : undefined}
						>
							<span>Alle Beiträge</span>
							<span class="tabular">{data.totalPublished}</span>
						</a>
					</li>
					{#each data.topics as item}
						<li>
							<a
								href="/?topic={encodeURIComponent(item.topic)}"
								class="topic-row"
								class:topic-row--active={data.activeTopic === item.topic}
								aria-current={data.activeTopic === item.topic ? 'page' : undefined}
							>
								<span>{item.topic}</span>
								<span class="tabular">{item.count}</span>
							</a>
						</li>
					{/each}
				</ul>
			</div>

			{#if data.tags && data.tags.length > 0}
				<div class="aside-block">
					<h2 class="aside-heading">Tags</h2>
					<div class="aside-tags" aria-label="Tag-Filter">
						{#each data.tags as item (item.tag)}
							<a
								href="/?tag={encodeURIComponent(item.tag)}#themen"
								class="label-chip label-chip--aside"
								class:label-chip--active={data.activeTag.toLowerCase() === item.tag.toLowerCase()}
								aria-current={data.activeTag.toLowerCase() === item.tag.toLowerCase()
									? 'page'
									: undefined}
							>
								<span>{item.tag}</span>
								<span class="label-chip-count tabular">{item.count}</span>
							</a>
						{/each}
					</div>
				</div>
			{/if}

			<div class="aside-block" id="rss">
				<h2 class="aside-heading">Abonnieren per RSS</h2>
				<p class="aside-copy">
					Neue Beiträge direkt im Feedreader — ohne Tracking und ohne E-Mail-Verteiler.
				</p>
				<div class="rss-box">
					<a href="/rss.xml" class="mono rss-url">RSS-Feed von nyxta.dev</a>
					<button type="button" class="rss-copy" title={rssUrl} onclick={copyRss}>
						{rssError ? 'Fehler' : copiedRss ? 'Kopiert' : 'Kopieren'}
					</button>
				</div>
			</div>

			<div class="aside-block">
				<h2 class="aside-heading">Direkt als Markdown</h2>
				<p class="aside-copy">
					Alle Beiträge stehen auch als reines Markdown für Skripte und KI-Agenten bereit.
				</p>
				<div class="md-links">
					<a href="/llms.txt" class="md-link mono">llms.txt</a>
					<a href="/llms-full.txt" class="md-link mono">llms-full.txt</a>
				</div>
			</div>
		</aside>
	</section>
</div>

<style>
	/* Swiss editorial opening band — aligned to the 8:4 editorial column axis */
	.intro {
		display: grid;
		grid-template-columns: minmax(0, 8fr) minmax(280px, 4fr);
		gap: var(--space-12);
		align-items: start;
		padding-top: var(--space-10);
		padding-bottom: var(--space-8);
	}

	.intro-main {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.intro-title {
		font-family: var(--font-display);
		font-size: clamp(28px, 3.1vw, 40px);
		font-weight: 600;
		line-height: 1.09;
		letter-spacing: -0.025em;
		color: var(--ink-primary);
		max-width: 28ch;
	}

	.intro-deck {
		font-family: var(--font-display);
		font-size: 17px;
		line-height: 1.62;
		color: var(--ink-secondary);
		max-width: 60ch;
		text-wrap: pretty;
	}

	.intro-facts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		font-size: 13px;
		color: var(--ink-muted);
	}

	.fact-sep {
		color: var(--line-control);
	}

	.intro-link {
		font-weight: 500;
		color: var(--accent);
	}

	.intro-link:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.intro-scope {
		min-width: 0;
		border-left: 1px solid var(--line-hairline);
		padding-left: var(--space-10);
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.scope-heading {
		font-size: 14px;
		font-weight: 600;
		line-height: 1.35;
		color: var(--ink-primary);
	}

	.section-dir-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.section-dir-item {
		border-top: 1px solid var(--line-hairline);
	}

	.section-dir-link {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: 10px 0;
		font-size: 14px;
		color: var(--ink-secondary);
		transition: color 140ms var(--ease);
	}

	.section-dir-link:hover {
		color: var(--accent);
	}

	.section-dir-label {
		font-weight: 500;
		color: var(--ink-primary);
	}

	.exercise-link .section-dir-label,
	.entry-arrow,
	.section-dir-link:hover .section-dir-label {
		color: var(--accent);
	}

	.section-dir-count {
		white-space: nowrap;
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--ink-muted);
	}

	.section-rule {
		margin: 0;
		border: 0;
		border-top: 1px solid var(--line-strong);
	}

	/* Main editorial grid — shares the exact 8:4 column axis with .intro */
	.editorial-grid {
		display: grid;
		grid-template-columns: minmax(0, 8fr) minmax(280px, 4fr);
		gap: var(--space-12);
		padding-top: var(--space-8);
		padding-bottom: 72px;
		scroll-margin-top: var(--space-6);
	}

	.index-col {
		min-width: 0;
	}

	.filter-banner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		padding: 12px 16px;
		margin-bottom: var(--space-6);
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 13px;
		color: var(--ink-secondary);
	}

	.filter-banner strong {
		color: var(--ink-primary);
		font-weight: 600;
	}

	.filter-clear {
		font-weight: 500;
		color: var(--accent);
		white-space: nowrap;
	}

	.filter-clear:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.mobile-topics {
		display: none;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-bottom: var(--space-5);
	}

	.index-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		padding-bottom: var(--space-5);
	}

	.index-head-left {
		display: flex;
		align-items: baseline;
		gap: var(--space-4);
	}

	.index-head h2 {
		font-size: 22px;
		font-weight: 600;
		letter-spacing: -0.015em;
	}

	.index-count {
		font-size: 13px;
		color: var(--ink-muted);
	}

	.index-search-form {
		flex: 0 1 240px;
	}

	.index-search {
		width: 100%;
		height: 36px;
		padding: 0 12px;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background-color: var(--bg-page);
		font-size: 13px;
		color: var(--ink-primary);
	}

	/* Featured latest issue in the Swiss issue gutter */
	.featured-issue {
		display: grid;
		grid-template-columns: 56px minmax(0, 1fr);
		gap: var(--space-4);
		padding: var(--space-8) 0;
		border-top: 1px solid var(--line-hairline);
	}

	.featured-body {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.featured-title {
		font-family: var(--font-display);
		font-size: clamp(24px, 2.4vw, 32px);
		font-weight: 600;
		line-height: 1.15;
		letter-spacing: -0.02em;
		color: var(--ink-primary);
	}

	.featured-title a {
		transition: color 140ms var(--ease);
	}

	.featured-title a:hover {
		color: var(--accent);
	}

	.featured-deck {
		font-family: var(--font-serif);
		font-size: 17px;
		line-height: 1.6;
		color: var(--ink-secondary);
		max-width: 64ch;
		text-wrap: pretty;
	}

	.featured-figure {
		min-width: 0;
		margin-top: var(--space-2);
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.featured-figure-link {
		display: block;
	}

	.featured-figure-link:hover {
		--cover-border: var(--line-control);
	}

	.featured-caption {
		font-size: 12px;
		line-height: 1.5;
		color: var(--ink-muted);
	}

	.featured-actions {
		padding-top: var(--space-1);
	}

	/* Archive issue list */
	.issue-list {
		list-style: none;
		padding: 0;
	}

	.issue-row {
		display: grid;
		grid-template-columns: 56px minmax(0, 1fr);
		gap: var(--space-4);
		padding: 28px 0;
		border-top: 1px solid var(--line-hairline);
	}

	.issue-gutter {
		padding-top: 5px;
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
	}

	.issue-inline-num {
		display: none;
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
	}

	.issue-content {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.issue-title {
		font-size: 21px;
		font-weight: 500;
		line-height: 1.28;
		letter-spacing: -0.01em;
		color: var(--ink-primary);
	}

	.issue-title a {
		transition: color 140ms var(--ease);
	}

	.issue-title a:hover {
		color: var(--accent);
	}

	.issue-excerpt {
		font-family: var(--font-serif);
		font-size: 15px;
		line-height: 1.6;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.issue-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3) var(--space-4);
	}

	.byline-author {
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
	}

	.byline-date {
		font-size: 13px;
		color: var(--ink-muted);
	}

	.byline-read {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.empty-front {
		padding: var(--space-8) 0;
		border-top: 1px solid var(--line-hairline);
		max-width: 600px;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.empty-front h3 {
		font-size: 22px;
		font-weight: 600;
		letter-spacing: -0.015em;
	}

	.empty-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		padding-top: var(--space-2);
	}

	.single-issue-note {
		padding-top: var(--space-5);
		border-top: 1px solid var(--line-hairline);
		font-size: 14px;
		line-height: 1.6;
		color: var(--ink-muted);
		text-wrap: pretty;
	}

	.single-issue-note a,
	.inline-reset-btn {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
		border: 0;
		padding: 0;
		background: none;
		cursor: pointer;
	}

	/* Right utility rail */
	.colophon-col {
		min-width: 0;
		border-left: 1px solid var(--line-hairline);
		padding-left: var(--space-10);
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	.aside-block {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		scroll-margin-top: var(--space-6);
	}

	.aside-heading {
		font-size: 14px;
		font-weight: 600;
		line-height: 1.35;
		color: var(--ink-primary);
	}

	.aside-copy {
		font-size: 13.5px;
		line-height: 1.55;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.topic-list {
		list-style: none;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.topic-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 36px;
		padding: 8px 12px;
		border-radius: var(--radius-sm);
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-secondary);
		transition:
			background-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.topic-row:hover {
		background-color: var(--bg-subtle);
		color: var(--ink-primary);
	}

	.topic-row--active {
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.rss-box {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: 6px 12px;
		min-height: 40px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.rss-url {
		font-size: 12px;
		color: var(--ink-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rss-copy {
		flex: none;
		min-height: 28px;
		padding: 0 6px;
		border: 0;
		border-radius: var(--radius-xs);
		background: none;
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
		cursor: pointer;
	}

	.rss-copy:hover {
		text-decoration: underline;
	}

	.md-links {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.md-link {
		display: inline-flex;
		align-items: center;
		min-height: 32px;
		padding: 0 10px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		color: var(--ink-secondary);
		transition:
			border-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.md-link:hover {
		border-color: var(--accent);
		color: var(--accent);
	}

	.intro-link:focus-visible,
	.topic-row:focus-visible,
	.rss-copy:focus-visible,
	.md-link:focus-visible,
	.featured-title a:focus-visible,
	.featured-figure-link:focus-visible,
	.issue-title a:focus-visible,
	.filter-clear:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 960px) {
		.intro {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-8);
			padding-top: var(--space-8);
			padding-bottom: var(--space-8);
		}
		.intro-scope {
			border-left: 0;
			border-top: 1px solid var(--line-hairline);
			padding-left: 0;
			padding-top: var(--space-6);
		}
		.mobile-topics {
			display: flex;
		}
		.aside-topics-desktop {
			display: none;
		}
		.editorial-grid {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-10);
			padding-top: var(--space-8);
			padding-bottom: var(--space-12);
		}
		.colophon-col {
			border-left: 0;
			border-top: 1px solid var(--line-hairline);
			padding-left: 0;
			padding-top: var(--space-8);
		}
	}

	@media (max-width: 600px) {
		.featured-issue,
		.issue-row {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-2);
			padding: var(--space-6) 0;
		}
		.issue-gutter {
			display: none;
		}
		.issue-inline-num {
			display: inline;
		}
		.index-search-form {
			flex: 1 1 100%;
		}
	}

	.aside-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.label-chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 22px;
		padding: 0 7px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-family: var(--font-mono);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--ink-secondary);
		text-decoration: none;
		transition:
			border-color 140ms var(--ease),
			color 140ms var(--ease),
			background-color 140ms var(--ease);
	}

	.label-chip:hover {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.label-chip--aside {
		height: 26px;
		padding: 0 8px;
		font-size: 12px;
	}

	.label-chip--active {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	.label-chip-count {
		font-size: 11px;
		color: var(--ink-muted);
	}

	.label-chip--active .label-chip-count {
		color: var(--accent);
	}

	@media (pointer: coarse) {
		.md-link {
			min-height: 40px;
			padding: 0 12px;
		}
	}
</style>
