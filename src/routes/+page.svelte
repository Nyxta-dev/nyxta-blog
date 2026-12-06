<script lang="ts">
	import WafDiagram from '$lib/components/WafDiagram.svelte';
	import { formatGermanDate, formatIssueNumber } from '$lib/slug';

	let { data } = $props();
	let copiedRss = $state(false);

	const rssUrl = $derived(`${data.site.url.replace(/\/+$/, '')}/rss.xml`);

	async function copyRss() {
		try {
			await navigator.clipboard.writeText(rssUrl);
			copiedRss = true;
			setTimeout(() => (copiedRss = false), 2000);
		} catch {}
	}
</script>

<svelte:head>
	<title>nyxta.dev — Technik-Journal</title>
	<meta
		name="description"
		content="Technische Notizen und Bauprotokolle von Cedric und Hack2C rund um selbst gehostete Infrastruktur, Netzwerke, Sicherheit und eigene Werkzeuge."
	/>
</svelte:head>

<div class="wrap">
	{#if data.lead}
		<section class="lead" aria-label="Aktuelle Ausgabe">
			<div class="lead-visual">
				<a href="/posts/{data.lead.slug}" class="lead-figure-link" aria-label={data.lead.title}>
					{#if data.lead.cover_image}
						<img
							src={data.lead.cover_image}
							alt={data.lead.cover_caption || data.lead.title}
							class="lead-image"
						/>
					{:else}
						<WafDiagram />
					{/if}
				</a>
				{#if data.lead.cover_caption}
					<p class="lead-caption">{data.lead.cover_caption}</p>
				{/if}
			</div>

			<div class="lead-copy">
				<div class="lead-meta-top">
					<span class="mono issue-label">Ausgabe {formatIssueNumber(data.lead.issue_number)}</span>
					<a href="/?topic={encodeURIComponent(data.lead.topic)}" class="topic-tag">
						{data.lead.topic}
					</a>
				</div>

				<h1 class="lead-title">
					<a href="/posts/{data.lead.slug}">{data.lead.title}</a>
				</h1>

				{#if data.lead.excerpt}
					<p class="lead-deck">{data.lead.excerpt}</p>
				{/if}

				<div class="lead-byline">
					<span class="byline-author">{data.lead.author_name}</span>
					<time class="mono byline-date" datetime={data.lead.published_at || ''}>
						{formatGermanDate(data.lead.published_at)}
					</time>
					<span class="byline-read">{data.lead.readingMinutes} Min. Lesezeit</span>
				</div>

				<div>
					<a href="/posts/{data.lead.slug}" class="btn btn--secondary">Beitrag lesen</a>
				</div>
			</div>
		</section>
	{:else}
		<section class="empty-front">
			<h1>Noch keine Beiträge veröffentlicht</h1>
			<p class="lead-deck">
				In diesem Thema gibt es noch keinen veröffentlichten Artikel. Neue Texte entstehen direkt in der
				Redaktion.
			</p>
			<div class="empty-actions">
				{#if data.activeTopic}
					<a href="/" class="btn btn--secondary">Alle Beiträge zeigen</a>
				{/if}
				<a href="/cms" class="btn btn--primary">Zur Redaktion</a>
			</div>
		</section>
	{/if}

	<hr class="section-rule" />

	<section class="editorial-grid" id="themen">
		<div class="index-col">
			<div class="index-head">
				<h2>{data.activeTopic ? `Thema: ${data.activeTopic}` : 'Alle Ausgaben'}</h2>
				<span class="mono index-count">
					{String(data.archive.length + (data.lead ? 1 : 0)).padStart(2, '0')}
					{data.archive.length + (data.lead ? 1 : 0) === 1 ? 'Beitrag' : 'Beiträge'}
				</span>
			</div>

			{#if data.archive.length > 0}
				<ol class="issue-list">
					{#each data.archive as post (post.id)}
						<li class="issue-row">
							<div class="issue-gutter mono">{formatIssueNumber(post.issue_number)}</div>
							<div class="issue-content">
								<h3 class="issue-title">
									<a href="/posts/{post.slug}">{post.title}</a>
								</h3>
								{#if post.excerpt}
									<p class="issue-excerpt">{post.excerpt}</p>
								{/if}
								<div class="issue-meta">
									<a href="/?topic={encodeURIComponent(post.topic)}" class="topic-tag">{post.topic}</a>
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
			{:else if data.lead}
				<div class="single-issue-note">
					<p>
						Ausgabe {formatIssueNumber(data.lead.issue_number)} ist aktuell der erste veröffentlichte
						Beitrag{data.activeTopic ? ` im Thema „${data.activeTopic}“` : ''}. Weitere Ausgaben folgen
						direkt aus der Redaktion unter <a href="/cms">/cms</a>.
					</p>
				</div>
			{/if}
		</div>

		<aside class="colophon-col" aria-label="Über das Journal und Themenfilter">
			<div class="aside-block">
				<h3>Über das Journal</h3>
				<p class="aside-prose">
					Cedric und Hack2C dokumentieren auf nyxta.dev echte Bauprojekte rund um selbst gehostete
					Infrastruktur, Netzwerke, Sicherheit und kleine Web-Werkzeuge.
				</p>
			</div>

			<div class="aside-block">
				<h3>Themen</h3>
				<ul class="topic-list">
					<li>
						<a href="/" class="topic-row" class:topic-row--active={!data.activeTopic}>
							<span>Alle Beiträge</span>
							<span class="mono">{String(data.totalPublished).padStart(2, '0')}</span>
						</a>
					</li>
					{#each data.topics as item}
						<li>
							<a
								href="/?topic={encodeURIComponent(item.topic)}"
								class="topic-row"
								class:topic-row--active={data.activeTopic === item.topic}
							>
								<span>{item.topic}</span>
								<span class="mono">{String(item.count).padStart(2, '0')}</span>
							</a>
						</li>
					{/each}
				</ul>
			</div>

			<div class="aside-block">
				<h3>Abonnieren per RSS</h3>
				<p class="aside-copy">
					Neue Ausgaben direkt im Feedreader — ohne Tracking und ohne E-Mail-Verteiler.
				</p>
				<div class="rss-box">
					<a href="/rss.xml" class="mono rss-url">{rssUrl}</a>
					<button type="button" class="rss-copy" onclick={copyRss}>
						{copiedRss ? 'Kopiert' : 'Kopieren'}
					</button>
				</div>
			</div>
		</aside>
	</section>
</div>

<style>
	.lead {
		display: grid;
		grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
		gap: var(--space-12);
		align-items: center;
		padding-top: 52px;
		padding-bottom: 52px;
	}

	.lead-visual {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.lead-figure-link {
		display: block;
	}

	.lead-image {
		display: block;
		width: 100%;
		aspect-ratio: 12 / 7;
		object-fit: cover;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.lead-caption {
		font-size: 12px;
		line-height: 1.5;
		color: var(--ink-muted);
	}

	.lead-copy {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.lead-meta-top {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.issue-label {
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
	}

	.lead-title {
		font-family: var(--font-display);
		font-size: clamp(30px, 3.2vw, 44px);
		font-weight: 600;
		line-height: 1.1;
		letter-spacing: -0.025em;
		color: var(--ink-primary);
	}

	.lead-title a:hover {
		color: var(--accent);
	}

	.lead-deck {
		font-family: var(--font-serif);
		font-size: 19px;
		line-height: 1.56;
		color: var(--ink-secondary);
	}

	.lead-byline {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-5);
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
		padding: 64px 0;
		max-width: 640px;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.empty-front h1 {
		font-size: 32px;
		font-weight: 600;
		letter-spacing: -0.02em;
	}

	.empty-actions {
		display: flex;
		gap: var(--space-3);
		padding-top: var(--space-2);
	}

	.section-rule {
		margin: 0;
		border: 0;
		border-top: 1px solid var(--line-strong);
	}

	.editorial-grid {
		display: grid;
		grid-template-columns: minmax(0, 8fr) minmax(260px, 3.6fr);
		gap: var(--space-12);
		padding-top: var(--space-12);
		padding-bottom: 72px;
	}

	.index-col {
		min-width: 0;
	}

	.index-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-4);
		padding-bottom: var(--space-6);
	}

	.index-head h2 {
		font-size: 24px;
		font-weight: 600;
		letter-spacing: -0.015em;
	}

	.index-count {
		font-size: 13px;
		color: var(--ink-muted);
	}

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
		padding-top: 4px;
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
	}

	.issue-content {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.issue-title {
		font-size: 22px;
		font-weight: 500;
		line-height: 1.28;
		letter-spacing: -0.01em;
		color: var(--ink-primary);
	}

	.issue-title a:hover {
		color: var(--accent);
	}

	.issue-excerpt {
		font-family: var(--font-serif);
		font-size: 15px;
		line-height: 1.6;
		color: var(--ink-secondary);
	}

	.issue-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-4);
		padding-top: var(--space-2);
	}

	.single-issue-note {
		padding: var(--space-6) 0;
		border-top: 1px solid var(--line-hairline);
		font-family: var(--font-serif);
		font-size: 16px;
		line-height: 1.65;
		color: var(--ink-secondary);
	}

	.single-issue-note a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.colophon-col {
		border-left: 1px solid var(--line-hairline);
		padding-left: var(--space-10);
		display: flex;
		flex-direction: column;
		gap: var(--space-10);
	}

	.aside-block {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.aside-block h3 {
		font-size: 15px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.aside-prose {
		font-family: var(--font-serif);
		font-size: 15px;
		line-height: 1.62;
		color: var(--ink-secondary);
	}

	.aside-copy {
		font-size: 14px;
		line-height: 1.5;
		color: var(--ink-secondary);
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
		padding: 10px 12px;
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
		border: 0;
		padding: 0;
		background: none;
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
		cursor: pointer;
	}

	.rss-copy:hover {
		text-decoration: underline;
	}

	.topic-row:focus-visible,
	.rss-copy:focus-visible,
	.lead-title a:focus-visible,
	.issue-title a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 960px) {
		.lead {
			grid-template-columns: 1fr;
			gap: var(--space-6);
			padding-top: var(--space-8);
			padding-bottom: var(--space-8);
		}
		.lead-visual {
			order: 2;
		}
		.lead-copy {
			order: 1;
		}
		.editorial-grid {
			grid-template-columns: 1fr;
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
		.issue-row {
			grid-template-columns: 1fr;
			gap: var(--space-2);
			padding: var(--space-6) 0;
		}
	}
</style>
