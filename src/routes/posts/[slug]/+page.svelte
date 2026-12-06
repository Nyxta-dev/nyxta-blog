<script lang="ts">
	import WafDiagram from '#lib/components/WafDiagram.svelte';
	import { attachCodeCopy, copyText } from '#lib/copyCode';
	import { authorInitials, formatGermanLongDate, formatIssueNumber } from '#lib/slug';

	let { data } = $props();
	let progress = $state(0);
	let showProgress = $state(false);
	let copiedMd = $state(false);
	let copiedLink = $state(false);
	let liveAnnouncement = $state('');
	let activeHeadingId = $state('');
	let proseContainer: HTMLElement | undefined = $state();

	const tocHeadings = $derived(data.post.headings.filter((h) => h.depth <= 3));
	const hasToc = $derived(tocHeadings.length >= 3);
	const canonicalUrl = $derived(`${data.site.url.replace(/\/+$/, '')}/posts/${data.post.slug}`);
	const ogImageUrl = $derived(
		data.post.cover_image
			? data.post.cover_image.startsWith('http')
				? data.post.cover_image
				: `${data.site.url.replace(/\/+$/, '')}${data.post.cover_image}`
			: ''
	);

	const showUpdatedDate = $derived.by(() => {
		if (!data.post.published_at || !data.post.updated_at) return false;
		const pub = Date.parse(data.post.published_at);
		const upd = Date.parse(data.post.updated_at);
		if (!Number.isFinite(pub) || !Number.isFinite(upd)) return false;
		return upd - pub > 24 * 60 * 60 * 1000;
	});

	async function copyArticleMarkdown() {
		try {
			const res = await fetch(`/posts/${data.post.slug}.md`);
			if (!res.ok) throw new Error('fetch failed');
			const md = await res.text();
			const ok = await copyText(md);
			if (!ok) throw new Error('copy failed');
			copiedMd = true;
			liveAnnouncement = 'Artikel als Markdown in die Zwischenablage kopiert.';
			setTimeout(() => (copiedMd = false), 2000);
		} catch {
			liveAnnouncement = 'Markdown konnte nicht kopiert werden.';
		}
	}

	async function copyArticleLink() {
		const url = typeof window !== 'undefined' ? window.location.href : canonicalUrl;
		const ok = await copyText(url);
		if (ok) {
			copiedLink = true;
			liveAnnouncement = 'Artikellink in die Zwischenablage kopiert.';
			setTimeout(() => (copiedLink = false), 2000);
		} else {
			liveAnnouncement = 'Link konnte nicht kopiert werden.';
		}
	}

	$effect(() => {
		const el = proseContainer;
		const headings = tocHeadings;
		let rafId = 0;

		const headingEls =
			el && headings.length >= 3
				? headings
						.map((h) => el.querySelector<HTMLElement>(`#${CSS.escape(h.id)}`))
						.filter((n): n is HTMLElement => Boolean(n))
				: [];

		function measure() {
			rafId = 0;
			showProgress = window.scrollY > 64;
			if (el) {
				const rect = el.getBoundingClientRect();
				const total = Math.max(1, el.offsetHeight - window.innerHeight * 0.6);
				const passed = Math.max(0, -rect.top + window.innerHeight * 0.25);
				progress = Math.min(1, Math.max(0, passed / total));
			} else {
				const doc = document.documentElement;
				const max = doc.scrollHeight - window.innerHeight;
				progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
			}

			if (headingEls.length > 0) {
				let current = headingEls[0].id;
				for (const node of headingEls) {
					if (node.getBoundingClientRect().top <= 120) {
						current = node.id;
					} else {
						break;
					}
				}
				activeHeadingId = current;
			}
		}

		function onScroll() {
			if (!rafId) {
				rafId = window.requestAnimationFrame(measure);
			}
		}

		measure();
		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('resize', onScroll, { passive: true });
		return () => {
			if (rafId) window.cancelAnimationFrame(rafId);
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('resize', onScroll);
		};
	});

	$effect(() => {
		const el = proseContainer;
		if (!el) return;
		return attachCodeCopy(el, (msg) => {
			liveAnnouncement = msg;
		});
	});
</script>

<svelte:head>
	<title>{data.post.title} — nyxta.dev</title>
	<meta name="description" content={data.post.excerpt || data.post.title} />
	<link rel="canonical" href={canonicalUrl} />
	<meta property="og:type" content="article" />
	<meta property="og:url" content={canonicalUrl} />
	<meta property="og:title" content={data.post.title} />
	<meta property="og:description" content={data.post.excerpt || data.post.title} />
	{#if ogImageUrl}
		<meta property="og:image" content={ogImageUrl} />
	{/if}
	{#if data.post.published_at}
		<meta property="article:published_time" content={data.post.published_at} />
	{/if}
	{#each data.post.tags ?? [] as tag (tag)}
		<meta property="article:tag" content={tag} />
	{/each}
	<link rel="alternate" type="text/markdown" href="/posts/{data.post.slug}.md" />
</svelte:head>

<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{liveAnnouncement}</div>

<div class="progress-track" class:progress-track--visible={showProgress} aria-hidden="true">
	<div class="progress-fill" style="transform: scaleX({progress})"></div>
</div>

<article class="wrap article-shell">
	<div class="article-frame" class:article-frame--toc={hasToc}>
		<header class="article-header">
			<div class="breadcrumb">
				<a href="/" class="crumb-back">Alle Beiträge</a>
				<span class="crumb-sep" aria-hidden="true">/</span>
				<span class="mono crumb-issue">Beitrag {formatIssueNumber(data.post.issue_number)}</span>
				<a href="/?topic={encodeURIComponent(data.post.topic)}" class="topic-tag">
					{data.post.topic}
				</a>
				{#if data.post.status === 'draft'}
					<span class="status-dot status-dot--draft">Entwurf (Vorschau)</span>
				{/if}
			</div>

			<h1 class="article-title">{data.post.title}</h1>

			{#if data.post.excerpt}
				<p class="article-deck">{data.post.excerpt}</p>
			{/if}

			{#if data.post.tags && data.post.tags.length > 0}
				<div class="article-tags" aria-label="Tags">
					{#each data.post.tags as tag (tag)}
						<a href="/?tag={encodeURIComponent(tag)}#themen" class="article-tag-chip">
							{tag}
						</a>
					{/each}
				</div>
			{/if}

			<div class="byline-bar">
				<div class="byline-person">
					<span class="avatar-mono mono" aria-hidden="true">
						{authorInitials(data.post.author_name)}
					</span>
					<div>
						<div class="byline-name">{data.post.author_name}</div>
						<div class="byline-sub">
							<time datetime={data.post.published_at || data.post.updated_at}>
								{formatGermanLongDate(data.post.published_at || data.post.updated_at)}
							</time>
							{#if showUpdatedDate}
								<span> · Aktualisiert am {formatGermanLongDate(data.post.updated_at)}</span>
							{/if}
							<span> · {data.post.readingMinutes} Min. Lesezeit</span>
						</div>
					</div>
				</div>
				<div class="byline-actions">
					<button type="button" class="md-action" onclick={copyArticleLink}>
						{copiedLink ? 'Link kopiert' : 'Link kopieren'}
					</button>
					<button type="button" class="md-action" onclick={copyArticleMarkdown}>
						{copiedMd ? 'Markdown kopiert' : 'Markdown kopieren'}
					</button>
					<a
						href="/posts/{data.post.slug}.md"
						class="md-action mono"
						title="Roh-Markdown öffnen (für LLMs & Skripte)"
						aria-label="Roh-Markdown dieses Beitrags öffnen"
					>
						.md
					</a>
					{#if data.session}
						<a href="/cms?id={data.post.id}" class="edit-link">Im CMS bearbeiten</a>
					{/if}
				</div>
			</div>
		</header>

		{#if data.post.cover_image || data.post.slug === 'crowdsec-waf-hetzner-proxy-wireguard'}
			<figure class="article-figure">
				{#if data.post.cover_image}
					{#if data.post.coverIsDrawing}
						<div class="article-cover-frame">
							<img
								src={data.post.cover_image}
								alt={data.post.cover_caption || data.post.title}
								class="article-cover article-cover--drawing"
								fetchpriority="high"
							/>
						</div>
					{:else}
						<img
							src={data.post.cover_image}
							alt={data.post.cover_caption || data.post.title}
							class="article-cover"
							fetchpriority="high"
						/>
					{/if}
				{:else}
					<WafDiagram />
				{/if}
				{#if data.post.cover_caption}
					<figcaption>{data.post.cover_caption}</figcaption>
				{/if}
			</figure>
		{/if}

		{#if hasToc}
			<details class="toc-mobile">
				<summary class="toc-mobile-summary">Inhaltsverzeichnis ({tocHeadings.length})</summary>
				<ol class="toc-list">
					{#each tocHeadings as h (h.id)}
						<li class:toc-sub={h.depth === 3}>
							<a href="#{h.id}" class="toc-link">{h.text}</a>
						</li>
					{/each}
				</ol>
			</details>
		{/if}

		<div class="article-body-grid" class:article-body-grid--toc={hasToc}>
			<div class="article-main">
				<div class="prose article-prose" bind:this={proseContainer}>
					{@html data.post.bodyHtml}
				</div>

				<div class="article-signoff">
					<span>
						Veröffentlicht im Thema
						<a href="/?topic={encodeURIComponent(data.post.topic)}">{data.post.topic}</a> · Neue
						Beiträge per <a href="/#rss">RSS-Feed</a> abonnieren.
					</span>
				</div>

				<nav class="article-nav" aria-label="Weitere Beiträge">
					<div class="art-nav-slot">
						{#if data.olderPost}
							<a href="/posts/{data.olderPost.slug}" class="art-nav-link">
								<span class="mono art-nav-label">
									Vorheriger Beitrag · {formatIssueNumber(data.olderPost.issue_number)}
								</span>
								<span class="art-nav-title">{data.olderPost.title}</span>
							</a>
						{/if}
					</div>

					<div class="art-nav-slot art-nav-slot--right">
						{#if data.newerPost}
							<a href="/posts/{data.newerPost.slug}" class="art-nav-link art-nav-link--right">
								<span class="mono art-nav-label">
									Neuerer Beitrag · {formatIssueNumber(data.newerPost.issue_number)}
								</span>
								<span class="art-nav-title">{data.newerPost.title}</span>
							</a>
						{:else}
							<a href="/" class="art-nav-overview">Zur Übersicht</a>
						{/if}
					</div>
				</nav>

				{#if data.olderPost && data.newerPost}
					<div class="art-nav-home-row">
						<a href="/" class="art-nav-overview">Zur Übersicht</a>
					</div>
				{/if}
			</div>

			{#if hasToc}
				<aside class="toc-desktop" aria-label="Inhaltsverzeichnis">
					<div class="toc-sticky">
						<p class="toc-title">Inhalt</p>
						<ol class="toc-list">
							{#each tocHeadings as h (h.id)}
								<li class:toc-sub={h.depth === 3}>
									<a
										href="#{h.id}"
										class="toc-link"
										class:toc-link--active={activeHeadingId === h.id}
										aria-current={activeHeadingId === h.id ? 'location' : undefined}
									>
										{h.text}
									</a>
								</li>
							{/each}
						</ol>
					</div>
				</aside>
			{/if}
		</div>
	</div>
</article>

<style>
	.progress-track {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		height: 2px;
		background-color: transparent;
		z-index: 40;
		pointer-events: none;
		opacity: 0;
		transition: opacity 160ms var(--ease);
	}

	.progress-track--visible {
		opacity: 1;
	}

	.progress-fill {
		width: 100%;
		height: 100%;
		background-color: var(--accent);
		transform-origin: left center;
		will-change: transform;
	}

	.article-shell {
		padding-top: var(--space-12);
		padding-bottom: 80px;
	}

	.article-frame {
		max-width: var(--prose-max);
		margin: 0 auto;
	}

	.article-frame--toc {
		max-width: 960px;
	}

	.article-header {
		max-width: var(--prose-max);
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.breadcrumb {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}

	.crumb-back {
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-muted);
	}

	.crumb-back:hover {
		color: var(--ink-primary);
	}

	.crumb-sep {
		color: var(--line-hairline);
	}

	.crumb-issue {
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
	}

	.article-title {
		font-family: var(--font-display);
		font-size: clamp(30px, 3.8vw, 44px);
		font-weight: 600;
		line-height: 1.1;
		letter-spacing: -0.025em;
		color: var(--ink-primary);
	}

	.article-deck {
		font-family: var(--font-serif);
		font-size: 20px;
		line-height: 1.56;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.byline-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		padding: var(--space-5) 0;
		margin-top: var(--space-2);
		border-top: 1px solid var(--line-hairline);
		border-bottom: 1px solid var(--line-hairline);
	}

	.byline-person {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.avatar-mono {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
	}

	.byline-name {
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-primary);
	}

	.byline-sub {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.byline-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}

	.md-action {
		display: inline-flex;
		align-items: center;
		min-height: 32px;
		padding: 0 10px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-secondary);
		cursor: pointer;
		transition:
			border-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.md-action:hover {
		border-color: var(--accent);
		color: var(--accent);
	}

	.md-action:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.edit-link {
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
		padding: 4px 0;
	}

	.edit-link:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.article-figure {
		margin-top: var(--space-10);
		margin-bottom: var(--space-10);
		max-width: 960px;
	}

	.article-cover {
		display: block;
		width: 100%;
		aspect-ratio: 16 / 9;
		max-height: 540px;
		object-fit: cover;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.article-cover-frame {
		padding: var(--space-5);
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	.article-cover--drawing {
		aspect-ratio: auto;
		width: auto;
		max-width: 100%;
		max-height: 520px;
		margin: 0 auto;
		object-fit: contain;
		border: 0;
		border-radius: 0;
		background-color: transparent;
	}

	:global(:root[data-theme='dark']) .article-cover--drawing {
		filter: invert(93%) hue-rotate(180deg);
	}

	.article-figure figcaption {
		margin-top: var(--space-3);
		font-size: 12px;
		line-height: 1.5;
		color: var(--ink-muted);
	}

	.toc-mobile {
		display: none;
		max-width: var(--prose-max);
		margin-top: var(--space-8);
		padding: 12px 16px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
	}

	.toc-mobile-summary {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.toc-mobile .toc-list {
		margin-top: var(--space-3);
	}

	.article-body-grid {
		margin-top: var(--space-10);
	}

	.article-body-grid--toc {
		display: grid;
		grid-template-columns: minmax(0, var(--prose-max)) 220px;
		gap: 60px;
		align-items: stretch;
	}

	.article-main {
		min-width: 0;
	}

	.article-prose {
		max-width: var(--prose-max);
	}

	.toc-desktop {
		min-width: 0;
	}

	.toc-sticky {
		position: sticky;
		top: var(--space-8);
		border-left: 1px solid var(--line-hairline);
		padding-left: var(--space-5);
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.toc-title {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.toc-list {
		list-style: none;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.toc-sub {
		padding-left: var(--space-3);
	}

	.toc-link {
		display: block;
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--ink-muted);
		transition: color 140ms var(--ease);
	}

	.toc-link:hover {
		color: var(--ink-primary);
	}

	.toc-link--active {
		color: var(--accent);
		font-weight: 500;
	}

	.article-signoff {
		margin-top: var(--space-12);
		padding-top: var(--space-5);
		border-top: 1px solid var(--line-hairline);
		font-size: 13px;
		color: var(--ink-muted);
	}

	.article-signoff a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.article-nav {
		margin-top: var(--space-6);
		padding-top: var(--space-6);
		border-top: 1px solid var(--line-hairline);
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-6);
	}

	.art-nav-slot {
		flex: 1 1 0;
		min-width: 0;
	}

	.art-nav-slot--right {
		display: flex;
		justify-content: flex-end;
	}

	.art-nav-link {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.art-nav-link--right {
		text-align: right;
	}

	.art-nav-label {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.art-nav-title {
		font-size: 14px;
		font-weight: 500;
		color: var(--ink-primary);
	}

	.art-nav-link:hover .art-nav-title {
		color: var(--accent);
	}

	.art-nav-home-row {
		margin-top: var(--space-4);
	}

	.art-nav-overview {
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
		white-space: nowrap;
	}

	.art-nav-overview:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.crumb-back:focus-visible,
	.edit-link:focus-visible,
	.art-nav-link:focus-visible,
	.art-nav-overview:focus-visible,
	.toc-link:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 1080px) {
		.article-frame--toc {
			max-width: var(--prose-max);
		}
		.article-body-grid--toc {
			display: block;
		}
		.toc-desktop {
			display: none;
		}
		.toc-mobile {
			display: block;
		}
	}

	@media (max-width: 760px) {
		.article-shell {
			padding-top: var(--space-8);
		}
		.article-nav {
			flex-direction: column;
			align-items: stretch;
		}
		.art-nav-slot--right {
			justify-content: flex-start;
		}
		.art-nav-link--right {
			text-align: left;
		}
	}

	@media (max-width: 600px) {
		.byline-bar {
			flex-direction: column;
			align-items: flex-start;
		}
	}

	.article-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: var(--space-3);
	}

	.article-tag-chip {
		display: inline-flex;
		align-items: center;
		height: 24px;
		padding: 0 8px;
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
			background-color 140ms var(--ease),
			color 140ms var(--ease);
	}

	.article-tag-chip:hover {
		border-color: var(--accent);
		background-color: var(--accent-soft);
		color: var(--accent);
	}

	@media (pointer: coarse) {
		.md-action {
			min-height: 40px;
			padding: 0 12px;
		}
	}
</style>
