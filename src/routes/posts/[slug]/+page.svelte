<script lang="ts">
	import WafDiagram from '$lib/components/WafDiagram.svelte';
	import { attachCodeCopy, copyText } from '$lib/copyCode';
	import { authorInitials, formatGermanLongDate, formatIssueNumber } from '$lib/slug';

	let { data } = $props();
	let progress = $state(0);
	let copiedMd = $state(false);
	let proseContainer: HTMLElement | undefined = $state();

	async function copyArticleMarkdown() {
		try {
			const res = await fetch(`/posts/${data.post.slug}.md`);
			if (!res.ok) return;
			const md = await res.text();
			if (await copyText(md)) {
				copiedMd = true;
				setTimeout(() => (copiedMd = false), 2000);
			}
		} catch {}
	}

	$effect(() => {
		function updateProgress() {
			const doc = document.documentElement;
			const max = doc.scrollHeight - window.innerHeight;
			progress = max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0;
		}
		updateProgress();
		window.addEventListener('scroll', updateProgress, { passive: true });
		window.addEventListener('resize', updateProgress, { passive: true });
		return () => {
			window.removeEventListener('scroll', updateProgress);
			window.removeEventListener('resize', updateProgress);
		};
	});

	$effect(() => {
		const el = proseContainer;
		if (!el) return;
		return attachCodeCopy(el);
	});
</script>

<svelte:head>
	<title>{data.post.title} — nyxta.dev</title>
	<meta name="description" content={data.post.excerpt || data.post.title} />
	<meta property="og:type" content="article" />
	<meta property="og:title" content={data.post.title} />
	<meta property="og:description" content={data.post.excerpt || data.post.title} />
	<link rel="alternate" type="text/markdown" href="/posts/{data.post.slug}.md" />
</svelte:head>

<div class="progress-track" aria-hidden="true">
	<div class="progress-fill" style="width: {progress}%"></div>
</div>

<article class="wrap article-shell">
	<header class="article-header">
		<div class="breadcrumb">
			<a href="/" class="crumb-back">Alle Beiträge</a>
			<span class="crumb-sep" aria-hidden="true">/</span>
			<span class="mono crumb-issue">Ausgabe {formatIssueNumber(data.post.issue_number)}</span>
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
						<span> · {data.post.readingMinutes} Min. Lesezeit</span>
					</div>
				</div>
			</div>
			<div class="byline-actions">
				<button type="button" class="md-action" onclick={copyArticleMarkdown}>
					{copiedMd ? 'Markdown kopiert' : 'Markdown kopieren'}
				</button>
				<a href="/posts/{data.post.slug}.md" class="md-action mono">.md</a>
				{#if data.session}
					<a href="/cms?id={data.post.id}" class="edit-link">Im CMS bearbeiten</a>
				{/if}
			</div>
		</div>
	</header>

	{#if data.post.cover_image || data.post.slug === 'crowdsec-waf-hetzner-proxy-wireguard'}
		<figure class="article-figure">
			{#if data.post.cover_image}
				<img
					src={data.post.cover_image}
					alt={data.post.cover_caption || data.post.title}
					class="article-cover"
				/>
			{:else}
				<WafDiagram />
			{/if}
			{#if data.post.cover_caption}
				<figcaption>{data.post.cover_caption}</figcaption>
			{/if}
		</figure>
	{/if}

	<div class="prose article-prose" bind:this={proseContainer}>
		{@html data.post.bodyHtml}
	</div>

	<nav class="article-nav" aria-label="Weitere Ausgaben">
		<div>
			{#if data.olderPost}
				<a href="/posts/{data.olderPost.slug}" class="art-nav-link">
					<span class="mono art-nav-label">
						Vorherige Ausgabe · {formatIssueNumber(data.olderPost.issue_number)}
					</span>
					<span class="art-nav-title">{data.olderPost.title}</span>
				</a>
			{:else if data.newerPost}
				<a href="/posts/{data.newerPost.slug}" class="art-nav-link">
					<span class="mono art-nav-label">
						Neuere Ausgabe · {formatIssueNumber(data.newerPost.issue_number)}
					</span>
					<span class="art-nav-title">{data.newerPost.title}</span>
				</a>
			{/if}
		</div>
		<a href="/" class="art-nav-overview">Zur Übersicht</a>
	</nav>
</article>

<style>
	.progress-track {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		height: 3px;
		background-color: transparent;
		z-index: 40;
		pointer-events: none;
	}

	.progress-fill {
		height: 100%;
		background-color: var(--accent);
		transition: width 60ms linear;
	}

	.article-shell {
		padding-top: 52px;
		padding-bottom: 80px;
	}

	.article-header,
	.article-figure,
	.article-prose,
	.article-nav {
		max-width: 920px;
		margin-left: auto;
		margin-right: auto;
	}

	.article-header {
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
		max-width: 820px;
		font-family: var(--font-display);
		font-size: clamp(32px, 4vw, 48px);
		font-weight: 600;
		line-height: 1.1;
		letter-spacing: -0.025em;
		color: var(--ink-primary);
	}

	.article-deck {
		max-width: 740px;
		font-family: var(--font-serif);
		font-size: 20px;
		line-height: 1.56;
		color: var(--ink-secondary);
	}

	.byline-bar {
		display: flex;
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
		gap: 8px;
	}

	.md-action {
		display: inline-flex;
		align-items: center;
		height: 28px;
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
	}

	.edit-link:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.article-figure {
		margin-top: var(--space-10);
		margin-bottom: var(--space-10);
	}

	.article-cover {
		display: block;
		width: 100%;
		height: auto;
		max-height: 540px;
		object-fit: cover;
		border-radius: var(--radius-md);
		border: 1px solid var(--line-hairline);
		background-color: var(--bg-subtle);
	}

	.article-figure figcaption {
		margin-top: var(--space-3);
		font-size: 12px;
		line-height: 1.5;
		color: var(--ink-muted);
	}

	.article-prose {
		max-width: var(--prose-max);
		margin-top: var(--space-10);
		margin-left: auto;
		margin-right: auto;
	}

	.article-nav {
		max-width: var(--prose-max);
		margin-top: var(--space-12);
		padding-top: var(--space-6);
		border-top: 1px solid var(--line-hairline);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-6);
	}

	.art-nav-link {
		display: flex;
		flex-direction: column;
		gap: 4px;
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
	.art-nav-overview:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 760px) {
		.article-shell {
			padding-top: var(--space-8);
		}
		.article-nav {
			flex-direction: column;
			align-items: flex-start;
		}
	}
</style>
