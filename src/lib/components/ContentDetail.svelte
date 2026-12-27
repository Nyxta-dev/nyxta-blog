<script lang="ts">
	import CoverImage from '#lib/components/CoverImage.svelte';
	import EntryRow from '#lib/components/EntryRow.svelte';
	import GlossaryCard from '#lib/components/GlossaryCard.svelte';
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import SpecSheet from '#lib/components/SpecSheet.svelte';
	import TocBar from '#lib/components/TocBar.svelte';
	import WafDiagram from '#lib/components/WafDiagram.svelte';
	import { attachCodeCopy, copyText } from '#lib/copyCode';
	import {
		allLabel,
		distinctTags,
		filterHref,
		gutterLabel,
		neighbourLabel
	} from '#lib/entries';
	import { formatGermanLongDate, formatIssueNumber } from '#lib/slug';
	import { displaySource } from '#lib/sources';
	import {
		aiAssistLabel,
		formatReviewDateGerman,
		statusLabel,
		type LicenseInfo,
		type SectionConfig
	} from '#lib/contentModel';
	import type { ArticleHeading } from '#lib/server/markdown';
	import type { LinkedPostSummary } from '#lib/server/linking';
	import type { Post } from '#lib/server/db';
	import type { PublicSession } from '#lib/server/auth';

	interface DetailPost extends Post {
		canonicalPath: string;
		authorProfileUrl?: string;
		socialImagePath?: string;
		markdownPath: string;
		folderLabel: string;
		coverIsDrawing: boolean;
		readingMinutes: number;
		bodyHtml: string;
		headings: ArticleHeading[];
		isUpdateDraftPreview?: boolean;
	}

	interface GuideStepSummary {
		stepNumber: number;
		slug: string;
		title: string;
		excerpt: string;
		url: string;
		stepUrl: string;
		estimated_time?: string;
		readingMinutes: number;
	}

	interface ActiveGuideStep {
		stepNumber: number;
		totalSteps: number;
		post: Post;
		bodyHtml: string;
		readingMinutes: number;
		prevUrl: string | null;
		nextUrl: string | null;
		prevTitle: string | null;
		nextTitle: string | null;
		overviewUrl: string;
	}

	let {
		section,
		sectionHidden = false,
		post,
		licenseInfo,
		complianceNotice,
		reviewOverdue,
		relatedPosts,
		backlinks,
		guideSteps,
		activeStep,
		newerPost,
		olderPost,
		siteUrl,
		session
	}: {
		section: SectionConfig;
		sectionHidden?: boolean;
		post: DetailPost;
		licenseInfo: LicenseInfo;
		complianceNotice: boolean;
		reviewOverdue: boolean;
		relatedPosts: LinkedPostSummary[];
		backlinks: LinkedPostSummary[];
		guideSteps: GuideStepSummary[];
		activeStep: ActiveGuideStep | null;
		newerPost: (Post & { url: string }) | null;
		olderPost: (Post & { url: string }) | null;
		siteUrl: string;
		session: PublicSession | null;
	} = $props();

	let progress = $state(0);
	let showProgress = $state(false);
	let copiedMd = $state(false);
	let copiedLink = $state(false);
	let liveAnnouncement = $state('');
	let activeHeadingId = $state('');
	let proseContainer: HTMLElement | undefined = $state();

	const tocHeadings = $derived(activeStep ? [] : post.headings.filter((h) => h.depth <= 3));
	const hasToc = $derived(tocHeadings.length >= 3);
	/** Links in the right column: the steps while reading a guide, otherwise the headings. */
	const outline = $derived.by(() => {
		if (activeStep) {
			const { stepNumber } = activeStep;
			return guideSteps.map((s) => ({
				href: s.stepUrl,
				text: s.title,
				active: s.stepNumber === stepNumber,
				sub: false
			}));
		}
		if (!hasToc) return [];
		return tocHeadings.map((h) => ({
			href: `#${h.id}`,
			text: h.text,
			active: h.id === activeHeadingId,
			sub: h.depth === 3
		}));
	});
	const canonicalUrl = $derived(`${siteUrl.replace(/\/+$/, '')}${post.canonicalPath}`);
	const ogImageUrl = $derived(
		post.cover_image
			? post.cover_image.startsWith('http')
				? post.cover_image
				: `${siteUrl.replace(/\/+$/, '')}${post.cover_image}`
			: ''
	);

	const showUpdatedDate = $derived.by(() => {
		if (!post.published_at || !post.updated_at) return false;
		const pub = Date.parse(post.published_at);
		const upd = Date.parse(post.updated_at);
		if (!Number.isFinite(pub) || !Number.isFinite(upd)) return false;
		return upd - pub > 24 * 60 * 60 * 1000;
	});

	const reviewedDateLabel = $derived(formatReviewDateGerman(post.reviewed_at));
	const standDateLabel = $derived(
		reviewedDateLabel || formatReviewDateGerman(post.updated_at || post.published_at)
	);
	const deck = $derived(
		activeStep
			? activeStep.post.excerpt
			: (post.type === 'glossar' && post.meta?.short) || post.excerpt
	);
	const tags = $derived(activeStep ? [] : distinctTags(post.topic, post.tags));

	async function copyArticleMarkdown() {
		try {
			const res = await fetch(post.markdownPath);
			if (!res.ok) throw new Error('fetch failed');
			const md = await res.text();
			const ok = await copyText(md);
			if (!ok) throw new Error('copy failed');
			copiedMd = true;
			liveAnnouncement = 'Inhalt als Markdown in die Zwischenablage kopiert.';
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
			liveAnnouncement = 'Link in die Zwischenablage kopiert.';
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

			// Nothing is marked before the first heading is reached.
			let current = '';
			for (const node of headingEls) {
				if (node.getBoundingClientRect().top > 120) break;
				current = node.id;
			}
			activeHeadingId = current;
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

<SeoMeta
	title={activeStep
		? `Schritt ${activeStep.stepNumber}: ${activeStep.post.title} — ${post.title} — nyxta.dev`
		: `${post.title} — nyxta.dev`}
	ogTitle={post.title}
	description={post.excerpt || post.meta?.short || post.title}
	path={post.canonicalPath}
	type="article"
	image={ogImageUrl || null}
	socialImagePath={post.socialImagePath}
	imageAlt={post.cover_caption || post.title}
	section={post.status === 'published' && !post.isUpdateDraftPreview && !sectionHidden && !activeStep
		? section
		: undefined}
	byline={{
		author: post.author_name,
		authorUrl: post.authorProfileUrl,
		published: post.published_at,
		modified: showUpdatedDate ? post.updated_at : undefined
	}}
	siteUrl={siteUrl}
/>

<svelte:head>
	{#if post.published_at}
		<meta property="article:published_time" content={post.published_at} />
	{/if}
	{#each post.tags ?? [] as tag (tag)}
		<meta property="article:tag" content={tag} />
	{/each}
	<link rel="alternate" type="text/markdown" href={post.markdownPath} />
</svelte:head>

{#snippet tools()}
	<div class="byline-actions">
		<button type="button" class="btn btn--ghost" onclick={copyArticleLink}>
			{copiedLink ? 'Link kopiert' : 'Link kopieren'}
		</button>
		<button type="button" class="btn btn--ghost" onclick={copyArticleMarkdown}>
			{copiedMd ? 'Markdown kopiert' : 'Markdown kopieren'}
		</button>
		<a
			href={post.markdownPath}
			class="btn btn--ghost"
			title="Roh-Markdown öffnen (für LLMs & Skripte)"
			aria-label=".md – Roh-Markdown öffnen"
		>
			.md
		</a>
		{#if session}
			<a href="/cms?id={post.id}" class="btn btn--ghost">Im CMS bearbeiten</a>
		{/if}
	</div>
{/snippet}

{#snippet linkedList(id: string, heading: string, posts: LinkedPostSummary[])}
	{#if posts.length > 0}
		<section class="after axis-full" aria-labelledby={id}>
			<div class="axis-row"><h2 {id} class="axis-body">{heading}</h2></div>
			<ul class="plain-list">
				{#each posts as linked (linked.slug)}
					<EntryRow
						level={3}
						gutter={gutterLabel(linked)}
						title={linked.title}
						href={linked.url}
						excerpt={linked.excerpt}
					/>
				{/each}
			</ul>
		</section>
	{/if}
{/snippet}

<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{liveAnnouncement}</div>

<div class="progress-track" class:progress-track--visible={showProgress} aria-hidden="true">
	<div class="progress-fill" style="transform: scaleX({progress})"></div>
</div>

<article class="wrap axis-page article">
	<header class="article-head axis-row">
		<p class="axis-gutter">
			{#if activeStep}
				<span class="axis-note">Schritt</span>
				<span class="axis-value">{activeStep.stepNumber} von {activeStep.totalSteps}</span>
			{:else if post.type === 'beitrag'}
				<a href={section.path} class="axis-note">{section.label}</a>
				<span class="axis-value">{formatIssueNumber(post.issue_number)}</span>
			{:else}
				<a href={section.path} class="axis-value">{section.label}</a>
			{/if}
		</p>

		<div class="axis-body head-text">
			{#if post.status !== 'published' || post.isUpdateDraftPreview || sectionHidden}
				<p class="head-status">
					{#if post.status !== 'published'}
						<span class="status-dot status-dot--draft">{statusLabel(post.status)} (Vorschau)</span>
					{:else if post.isUpdateDraftPreview}
						<span class="status-dot status-dot--draft">Änderungsentwurf (Vorschau)</span>
					{/if}
					{#if sectionHidden}
						<span class="status-dot status-dot--draft">Bereich ausgeblendet</span>
					{/if}
				</p>
			{/if}

			{#if activeStep}
				<p class="head-guide">
					{section.singular}: <a href={activeStep.overviewUrl}>{post.title}</a>
				</p>
			{/if}

			<h1 class="axis-title">{activeStep?.post.title ?? post.title}</h1>

			{#if deck}
				<p class="head-deck">{deck}</p>
			{/if}

			{#if activeStep}
				<ul class="facts">
					{#if activeStep.post.meta?.estimated_time}
						<li>Dauer: {activeStep.post.meta.estimated_time}</li>
					{/if}
					<li>{activeStep.readingMinutes} Min. Lesezeit</li>
					{#if activeStep.post.reviewed_at}
						<li>
							Zuletzt geprüft am
							<time datetime={activeStep.post.reviewed_at}>
								{formatReviewDateGerman(activeStep.post.reviewed_at)}
							</time>
						</li>
					{/if}
				</ul>
			{:else}
				<ul class="facts">
					<li><a href={filterHref('/suche', 'topic', post.topic)}>{post.topic}</a></li>
					<li>
						{#if post.authorProfileUrl}
							<a href={post.authorProfileUrl} rel="author noreferrer">{post.author_name}</a>
						{:else}
							{post.author_name}
						{/if}
					</li>
					<li>
						<time datetime={post.published_at || post.updated_at}>
							{formatGermanLongDate(post.published_at || post.updated_at)}
						</time>
					</li>
					{#if showUpdatedDate}
						<li>
							Aktualisiert am
							<time datetime={post.updated_at}>{formatGermanLongDate(post.updated_at)}</time>
						</li>
					{/if}
					<li>{post.readingMinutes} Min. Lesezeit</li>
					{#if reviewedDateLabel}
						<li>
							Zuletzt geprüft am
							<time datetime={post.reviewed_at || ''}>{reviewedDateLabel}</time>
						</li>
					{/if}
					{#if reviewOverdue}
						<li class="overdue">Prüfung überfällig</li>
					{/if}
				</ul>
			{/if}

			{#if tags.length > 0}
				<ul class="chip-row" aria-label="Tags">
					{#each tags as tag (tag)}
						<li><a href={filterHref('/suche', 'tag', tag)} class="label-chip">{tag}</a></li>
					{/each}
				</ul>
			{/if}

			{#if complianceNotice}
				<aside class="legal-notice" role="note" aria-label="Hinweis zur Rechtsberatung">
					<strong>Hinweis — keine Rechtsberatung</strong>
					<p>
						Dieser Beitrag dient der allgemeinen technischen und organisatorischen Orientierung im
						Themenfeld Compliance und Governance und ersetzt keine individuelle Rechtsberatung.
						{#if standDateLabel}Stand: {standDateLabel}.{/if}
					</p>
				</aside>
			{/if}
		</div>
	</header>

	<!-- Below 1080px this box dissolves, so the contents bar sticks along the whole article. -->
	<div class="article-aside">
		{#if !activeStep}
			<SpecSheet type={post.type} meta={post.meta} {licenseInfo} />
		{/if}

		{#if hasToc}
			<TocBar headings={tocHeadings} activeId={activeHeadingId} />
		{/if}

		<div class="aside-sticky">
			{#if outline.length > 0}
				<nav class="toc-desktop" aria-label={activeStep ? 'Schritte' : 'Inhaltsverzeichnis'}>
					<p class="toc-title">{activeStep ? 'Schritte' : 'Inhalt'}</p>
					<ol class="plain-list">
						{#each outline as item (item.href)}
							<li>
								<a
									href={item.href}
									class="toc-link"
									class:toc-link--sub={item.sub}
									class:toc-link--active={item.active}
									aria-current={item.active ? (activeStep ? 'step' : 'location') : undefined}
								>
									{item.text}
								</a>
							</li>
						{/each}
					</ol>
				</nav>
			{/if}
			{@render tools()}
		</div>
	</div>

	<div class="article-body axis-row">
		{#if activeStep}
			<!-- Guided step view (Issue #6), works without JavaScript and on phones -->
			<div
				class="axis-body guide-progress"
				role="progressbar"
				aria-label="Fortschritt im Leitfaden"
				aria-valuemin="1"
				aria-valuemax={activeStep.totalSteps}
				aria-valuenow={activeStep.stepNumber}
				aria-valuetext="Schritt {activeStep.stepNumber} von {activeStep.totalSteps}"
			>
				<div style="width: {Math.round((activeStep.stepNumber / activeStep.totalSteps) * 100)}%"></div>
			</div>

			<div class="axis-body prose" bind:this={proseContainer}>
				{@html activeStep.bodyHtml}
			</div>

			<nav class="axis-body guide-step-nav" aria-label="Leitfaden-Navigation">
				{#if activeStep.nextUrl}
					<a href={activeStep.nextUrl} class="btn btn--primary">Nächster: {activeStep.nextTitle}</a>
				{:else}
					<a href={activeStep.overviewUrl} class="btn btn--primary">Leitfaden abschließen</a>
				{/if}
				{#if activeStep.prevUrl}
					<a href={activeStep.prevUrl} class="btn btn--secondary">
						Vorheriger: {activeStep.prevTitle}
					</a>
				{/if}
				<a href={activeStep.overviewUrl} class="btn btn--ghost">Zur Übersicht</a>
			</nav>
		{:else}
			{#if post.cover_image || post.slug === 'crowdsec-waf-hetzner-proxy-wireguard'}
				<figure class="axis-body article-figure">
					{#if post.cover_image}
						<CoverImage
							src={post.cover_image}
							alt={post.cover_caption || post.title}
							drawing={post.coverIsDrawing}
							priority
						/>
					{:else}
						<WafDiagram />
					{/if}
					{#if post.cover_caption}
						<figcaption>{post.cover_caption}</figcaption>
					{/if}
				</figure>
			{/if}

			{#if post.type === 'leitfaden'}
				<section class="axis-full guide-steps" aria-labelledby="guide-steps-heading">
					<div class="axis-row">
						<div class="axis-body guide-steps-head">
							<div>
								<h2 id="guide-steps-heading">Schritte in diesem Leitfaden</h2>
								<p>
									{guideSteps.length}
									{guideSteps.length === 1 ? 'Schritt' : 'Schritte'}
									{#if post.meta?.estimated_time}
										· Geschätzte Dauer: {post.meta.estimated_time}
									{/if}
								</p>
							</div>
							{#if guideSteps.length > 0}
								<a href={guideSteps[0].stepUrl} class="btn btn--primary">Leitfaden starten</a>
							{:else}
								<p>
									Für diesen Leitfaden sind aktuell noch keine veröffentlichten Schritte hinterlegt.
								</p>
							{/if}
						</div>
					</div>
					<ol class="plain-list">
						{#each guideSteps as step (step.slug)}
							<EntryRow
								level={3}
								gutter={{ value: String(step.stepNumber).padStart(2, '0') }}
								title={step.title}
								href={step.stepUrl}
								excerpt={step.excerpt}
								facts={[{ text: step.estimated_time || `${step.readingMinutes} Min.` }]}
							/>
						{/each}
					</ol>
				</section>
			{/if}

			{#if post.bodyHtml.trim()}
				<div class="axis-body prose" bind:this={proseContainer}>
					{@html post.bodyHtml}
				</div>
			{/if}

			{#if post.sources && post.sources.length > 0}
				<section class="after axis-body" aria-labelledby="sources-heading">
					<h2 id="sources-heading">Quellen &amp; Referenzen</h2>
					<ul class="sources">
						{#each post.sources as src (src)}
							{@const source = displaySource(src)}
							<li>
								{#if source.href}
									<a href={source.href} target="_blank" rel="noopener noreferrer">{source.text}</a>
								{:else}
									{source.text}
								{/if}
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			{@render linkedList('related-heading', 'Verwandte Inhalte', relatedPosts)}
			{@render linkedList('backlinks-heading', 'Wird erwähnt in', backlinks)}

			<nav class="after axis-full article-nav" aria-labelledby="next-heading">
				<div class="axis-row"><h2 id="next-heading" class="axis-body">Weiterlesen</h2></div>
				{#if newerPost || olderPost}
					<ul class="plain-list">
						{#if newerPost}
							<EntryRow
								level={3}
								gutter={neighbourLabel(newerPost, true)}
								title={newerPost.title}
								href={newerPost.url}
								excerpt={newerPost.excerpt}
							/>
						{/if}
						{#if olderPost}
							<EntryRow
								level={3}
								gutter={neighbourLabel(olderPost, false)}
								title={olderPost.title}
								href={olderPost.url}
								excerpt={olderPost.excerpt}
							/>
						{/if}
					</ul>
				{/if}
				<div class="axis-row">
					<div class="axis-body">
						<a href={section.path} class="btn btn--secondary">{allLabel(section)}</a>
					</div>
				</div>
			</nav>
		{/if}

		<footer class="axis-body article-signoff">
			<p>
				Lizenz:
				<a href={licenseInfo.url} target="_blank" rel="noopener noreferrer">{licenseInfo.name}</a>
			</p>
			{#if !activeStep}
				<p>
					Veröffentlicht im Thema
					<a href={filterHref('/suche', 'topic', post.topic)}>{post.topic}</a> · Neue Inhalte per
					<a href="/#rss">RSS-Feed</a> abonnieren.
				</p>
			{/if}
			{#if post.ai_assist}
				<p>Transparenzhinweis: {aiAssistLabel(post.ai_assist)}.</p>
			{/if}
			<div class="signoff-tools">{@render tools()}</div>
		</footer>
	</div>
</article>

<GlossaryCard container={proseContainer} html={activeStep?.bodyHtml ?? post.bodyHtml} />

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

	/* Head */
	.article-head .axis-gutter a {
		line-height: 24px;
	}

	.article-head .axis-gutter a:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.head-text {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		max-width: var(--prose-max);
	}

	.head-status {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4);
	}

	.head-guide {
		font-size: var(--text-md);
		color: var(--ink-muted);
	}

	.head-guide a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.head-deck {
		font-size: var(--text-xl);
		line-height: 1.5;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.overdue {
		font-weight: 500;
		color: var(--status-draft);
	}

	.legal-notice {
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--line-control);
		border-left: 3px solid var(--status-draft);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		font-size: var(--text-sm);
		line-height: 1.55;
		color: var(--ink-secondary);
	}

	.legal-notice strong {
		color: var(--ink-primary);
	}

	/* Right column */
	.toc-title {
		margin-bottom: var(--space-2);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	/* The line stands outside, so the text keeps the edge of the column. */
	.toc-link {
		display: block;
		margin-left: calc(-1 * var(--space-4));
		padding: var(--space-1) 0 var(--space-1) 14px;
		border-left: 2px solid var(--line-hairline);
		font-size: var(--text-sm);
		line-height: 1.4;
		color: var(--ink-muted);
	}

	.toc-link--sub {
		padding-left: 26px;
	}

	.toc-link:hover {
		color: var(--ink-primary);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.toc-link--active {
		border-left-color: var(--accent);
		color: var(--accent);
	}

	.byline-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	/* Body */
	.article-body {
		margin-top: var(--space-10);
	}

	.axis-full {
		grid-column: 1 / -1;
		min-width: 0;
	}

	.article-body > .prose,
	.article-body > .article-figure,
	.article-body > .guide-progress,
	.article-body > .guide-step-nav {
		max-width: var(--prose-max);
	}

	.article-figure {
		margin-bottom: var(--space-10);
	}

	.article-figure figcaption {
		margin-top: var(--space-2);
		font-size: var(--text-xs);
		line-height: 1.5;
		color: var(--ink-muted);
	}

	/* Leitfaden (Issue #6) */
	.guide-steps {
		margin-bottom: var(--space-10);
		border-bottom: 1px solid var(--line-hairline);
	}

	.guide-steps-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3) var(--space-6);
		padding-bottom: var(--space-5);
	}

	.guide-steps-head p {
		margin-top: var(--space-1);
		font-size: var(--text-sm);
		color: var(--ink-muted);
	}

	.guide-progress {
		height: 4px;
		margin-bottom: var(--space-10);
		border-radius: var(--radius-xs);
		background-color: var(--bg-raised);
		overflow: hidden;
	}

	.guide-progress > div {
		height: 100%;
		background-color: var(--accent);
	}

	.guide-step-nav {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		margin-top: var(--space-12);
	}

	/* Titles of steps can be long, so these buttons may wrap. */
	.guide-step-nav .btn {
		height: auto;
		min-height: 36px;
		padding-block: var(--space-2);
		line-height: 1.35;
		text-align: left;
		white-space: normal;
	}

	/* After the text */
	.after {
		margin-top: var(--space-16);
	}

	.after h2,
	.guide-steps h2 {
		font-size: var(--text-xl);
		font-weight: 600;
		line-height: 1.3;
		letter-spacing: -0.015em;
	}

	.after h2 {
		padding-bottom: var(--space-4);
	}

	.sources {
		padding-left: var(--space-5);
		font-size: var(--text-md);
		line-height: 1.6;
		color: var(--ink-secondary);
	}

	.sources li + li {
		margin-top: var(--space-2);
	}

	.sources a,
	.article-signoff p a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
		overflow-wrap: anywhere;
	}

	.article-nav .plain-list {
		margin-bottom: var(--space-5);
		border-bottom: 1px solid var(--line-hairline);
	}

	.article-signoff {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		max-width: var(--prose-max);
		margin-top: var(--space-16);
		font-size: var(--text-sm);
		line-height: 1.6;
		color: var(--ink-muted);
	}

	@media (min-width: 1081px) {
		.article {
			display: grid;
			grid-template-columns: minmax(0, 1fr) var(--aside-col);
			grid-template-rows: auto 1fr;
			column-gap: var(--space-12);
		}

		.article-aside {
			grid-column: 2;
			grid-row: 1 / span 2;
			display: flex;
			flex-direction: column;
			gap: var(--space-10);
			padding-top: var(--space-1);
			padding-left: var(--space-10);
		}

		/* Scrolls on its own when it is taller than the window. */
		.aside-sticky {
			position: sticky;
			top: var(--space-8);
			display: flex;
			flex-direction: column;
			gap: var(--space-8);
			max-height: calc(100vh - 2 * var(--space-8));
			margin-left: calc(-1 * var(--space-5));
			padding: 2px 2px 2px var(--space-5);
			overflow-y: auto;
		}

		.signoff-tools {
			display: none;
		}
	}

	@media (max-width: 1080px) {
		.article-aside {
			display: contents;
		}

		.aside-sticky {
			display: none;
		}

		.article-aside > :global(.spec-sheet) {
			max-width: calc(var(--axis) + var(--prose-max));
			margin-top: var(--space-8);
			padding-left: var(--axis);
		}

		.article-body {
			max-width: calc(var(--axis) + var(--prose-max));
			margin-top: var(--space-8);
		}

		/* Jump targets stay clear of the contents bar. */
		.article-body :global(:is(h2, h3, h4)) {
			scroll-margin-top: 72px;
		}

		.signoff-tools {
			margin-top: var(--space-4);
		}
	}

	@media (max-width: 720px) {
		.head-deck {
			font-size: var(--text-lg);
		}

		.article-aside > :global(.spec-sheet) {
			padding-left: 0;
		}

		.after,
		.article-signoff {
			margin-top: var(--space-12);
		}

		.guide-step-nav .btn {
			flex: 1 1 100%;
			justify-content: flex-start;
		}
	}
</style>
