<script lang="ts">
	import CoverImage from '#lib/components/CoverImage.svelte';
	import GlossaryCard from '#lib/components/GlossaryCard.svelte';
	import WafDiagram from '#lib/components/WafDiagram.svelte';
	import SeoMeta from '#lib/components/SeoMeta.svelte';
	import { attachCodeCopy, copyText } from '#lib/copyCode';
	import { authorInitials, formatGermanLongDate, formatIssueNumber } from '#lib/slug';
	import { displaySource } from '#lib/sources';
	import {
		SECTION_CONFIGS,
		aiAssistLabel,
		formatReviewDateGerman,
		mitreAttackUrl,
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

	const hasTypeSpecBox = $derived(
		post.type === 'glossar' ||
			post.type === 'use-case' ||
			post.type === 'regel' ||
			post.type === 'vorlage'
	);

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

<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{liveAnnouncement}</div>

<div class="progress-track" class:progress-track--visible={showProgress} aria-hidden="true">
	<div class="progress-fill" style="transform: scaleX({progress})"></div>
</div>

<article class="wrap article-shell">
	<div class="article-frame" class:article-frame--toc={hasToc}>
		<header class="article-header">
			<div class="breadcrumb">
				<a href={section.path} class="crumb-back">{section.label}</a>
				<span class="crumb-sep" aria-hidden="true">/</span>
				{#if post.type === 'beitrag'}
					<span class="mono crumb-issue">Beitrag {formatIssueNumber(post.issue_number)}</span>
				{:else}
					<span class="mono crumb-issue">{section.singular}</span>
				{/if}
				<a href="/suche?topic={encodeURIComponent(post.topic)}" class="topic-tag">
					{post.topic}
				</a>
				{#if post.status !== 'published'}
					<span class="status-dot status-dot--draft">{statusLabel(post.status)} (Vorschau)</span>
				{:else if post.isUpdateDraftPreview}
					<span class="status-dot status-dot--draft">Änderungsentwurf (Vorschau)</span>
				{/if}
				{#if sectionHidden}
					<span class="status-dot status-dot--draft">Bereich ausgeblendet</span>
				{/if}
			</div>

			<h1 class="article-title">{post.title}</h1>

			{#if post.type === 'glossar' && post.meta?.short}
				<p class="article-deck">{post.meta.short}</p>
			{:else if post.excerpt}
				<p class="article-deck">{post.excerpt}</p>
			{/if}

			{#if post.tags && post.tags.length > 0}
				<div class="article-tags" aria-label="Tags">
					{#each post.tags as tag (tag)}
						<a href="/suche?tag={encodeURIComponent(tag)}" class="article-tag-chip">
							{tag}
						</a>
					{/each}
				</div>
			{/if}

			<div class="byline-bar">
				<div class="byline-person">
					<span class="avatar-mono mono" aria-hidden="true">
						{authorInitials(post.author_name)}
					</span>
					<div>
						<div class="byline-name">
							{#if post.authorProfileUrl}
								<a href={post.authorProfileUrl} rel="author noreferrer">{post.author_name}</a>
							{:else}
								{post.author_name}
							{/if}
						</div>
						<div class="byline-sub">
							<time datetime={post.published_at || post.updated_at}>
								{formatGermanLongDate(post.published_at || post.updated_at)}
							</time>
							{#if showUpdatedDate}
								<span> · Aktualisiert am {formatGermanLongDate(post.updated_at)}</span>
							{/if}
							<span> · {post.readingMinutes} Min. Lesezeit</span>
							{#if reviewedDateLabel}
								<span> · Zuletzt geprüft am <time datetime={post.reviewed_at || ''}>{reviewedDateLabel}</time></span>
							{/if}
							{#if reviewOverdue}
								<span class="review-overdue-badge"> · Prüfung überfällig</span>
							{/if}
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
						href={post.markdownPath}
						class="md-action mono"
						title="Roh-Markdown öffnen (für LLMs & Skripte)"
						aria-label=".md – Roh-Markdown öffnen"
					>
						.md
					</a>
					{#if session}
						<a href="/cms?id={post.id}" class="edit-link">Im CMS bearbeiten</a>
					{/if}
				</div>
			</div>

			{#if complianceNotice}
				<aside class="legal-notice-box" role="note" aria-label="Hinweis zur Rechtsberatung">
					<strong>Hinweis — keine Rechtsberatung</strong>
					<p>
						Dieser Beitrag dient der allgemeinen technischen und organisatorischen Orientierung im
						Themenfeld Compliance und Governance und ersetzt keine individuelle Rechtsberatung.
						{#if standDateLabel}
							<span class="mono"> Stand: {standDateLabel}.</span>
						{/if}
					</p>
				</aside>
			{/if}

			{#if hasTypeSpecBox}
				<section class="spec-sheet" aria-label="Eigenschaften">
					<dl class="spec-grid">
						{#if post.type === 'glossar'}
							{#if post.meta?.en_term}
								<div class="spec-cell">
									<dt>Englischer Begriff</dt>
									<dd class="mono">{post.meta.en_term}</dd>
								</div>
							{/if}
							{#if post.meta?.aliases && post.meta.aliases.length > 0}
								<div class="spec-cell">
									<dt>Synonyme &amp; Kürzel</dt>
									<dd>{post.meta.aliases.join(', ')}</dd>
								</div>
							{/if}
						{/if}

						{#if post.type === 'use-case'}
							{#if post.meta?.severity}
								<div class="spec-cell">
									<dt>Schweregrad</dt>
									<dd>{post.meta.severity}</dd>
								</div>
							{/if}
							{#if post.meta?.maturity}
								<div class="spec-cell">
									<dt>Reifegrad</dt>
									<dd>{post.meta.maturity}</dd>
								</div>
							{/if}
							{#if post.meta?.data_sources && post.meta.data_sources.length > 0}
								<div class="spec-cell spec-cell--wide">
									<dt>Datenquellen</dt>
									<dd>{post.meta.data_sources.join(', ')}</dd>
								</div>
							{/if}
							{#if post.meta?.mitre_attack && post.meta.mitre_attack.length > 0}
								<div class="spec-cell spec-cell--wide">
									<dt>MITRE ATT&amp;CK</dt>
									<dd class="mitre-list">
										{#each post.meta.mitre_attack as tech (tech)}
											<span class="mitre-pair">
												<a href="/suche?mitre={encodeURIComponent(tech)}" class="mitre-chip mono">
													{tech}
												</a>
												<a
													href={mitreAttackUrl(tech)}
													target="_blank"
													rel="noopener noreferrer"
													class="mitre-ext"
													aria-label="{tech} auf attack.mitre.org öffnen"
												>
													ATT&amp;CK
												</a>
											</span>
										{/each}
									</dd>
								</div>
							{/if}
							{#if post.meta?.false_positives && post.meta.false_positives.length > 0}
								<div class="spec-cell spec-cell--wide">
									<dt>Bekannte Fehlalarme</dt>
									<dd>{post.meta.false_positives.join(' · ')}</dd>
								</div>
							{/if}
						{/if}

						{#if post.type === 'regel'}
							{#if post.meta?.format}
								<div class="spec-cell">
									<dt>Regelformat</dt>
									<dd class="mono">{post.meta.format}</dd>
								</div>
							{/if}
							{#if post.meta?.rule_file}
								{@const ruleHref =
									post.meta.rule_file.startsWith('/rules/') ||
									post.meta.rule_file.startsWith('/downloads/') ||
									post.meta.rule_file.startsWith('https://')
										? post.meta.rule_file
										: post.meta.rule_file.startsWith('rules/') ||
											  post.meta.rule_file.startsWith('downloads/')
											? `/${post.meta.rule_file}`
											: null}
								<div class="spec-cell">
									<dt>Regeldatei</dt>
									<dd class="mono">
										{#if ruleHref}
											<a href={ruleHref} download>{post.meta.rule_file}</a>
										{:else}
											{post.meta.rule_file}
										{/if}
									</dd>
								</div>
							{/if}
							{#if post.meta?.tested_with && post.meta.tested_with.length > 0}
								<div class="spec-cell spec-cell--wide">
									<dt>Getestet mit</dt>
									<dd>{post.meta.tested_with.join(', ')}</dd>
								</div>
							{/if}
							{#if post.meta?.mitre_attack && post.meta.mitre_attack.length > 0}
								<div class="spec-cell spec-cell--wide">
									<dt>MITRE ATT&amp;CK</dt>
									<dd class="mitre-list">
										{#each post.meta.mitre_attack as tech (tech)}
											<span class="mitre-pair">
												<a href="/suche?mitre={encodeURIComponent(tech)}" class="mitre-chip mono">
													{tech}
												</a>
												<a
													href={mitreAttackUrl(tech)}
													target="_blank"
													rel="noopener noreferrer"
													class="mitre-ext"
													aria-label="{tech} auf attack.mitre.org öffnen"
												>
													ATT&amp;CK
												</a>
											</span>
										{/each}
									</dd>
								</div>
							{/if}
						{/if}

						{#if post.type === 'vorlage'}
							{#if post.meta?.audience}
								<div class="spec-cell">
									<dt>Zielgruppe</dt>
									<dd>{post.meta.audience}</dd>
								</div>
							{/if}
							<div class="spec-cell">
								<dt>Lizenz</dt>
								<dd>
									<a href={licenseInfo.url} target="_blank" rel="noopener noreferrer">
										{licenseInfo.id}
									</a>
								</dd>
							</div>
							{#if post.meta?.download}
								<div class="spec-cell spec-cell--wide vorlage-download-cell">
									<dt>Vorlage herunterladen</dt>
									<dd class="vorlage-download-row">
										<a href={post.meta.download} download class="btn btn--primary">
											Datei herunterladen
										</a>
										<span class="mono vorlage-download-path">{post.meta.download}</span>
									</dd>
								</div>
							{/if}
						{/if}
					</dl>
				</section>
			{/if}
		</header>

		{#if post.type === 'leitfaden' && activeStep}
			<!-- Guided step view (Issue #6) — 100% functional without JS and responsive on mobile -->
			<section class="guide-step-shell" aria-labelledby="guide-step-heading">
				<div class="guide-progress-card">
					<div class="guide-progress-top">
						<span class="mono guide-progress-label">
							Schritt {activeStep.stepNumber} von {activeStep.totalSteps}
						</span>
						<a href={activeStep.overviewUrl} class="guide-overview-link">
							Zurück zur Übersicht
						</a>
					</div>
					<div
						class="guide-progress-bar"
						role="progressbar"
						aria-label="Fortschritt im Leitfaden"
						aria-valuemin="1"
						aria-valuemax={activeStep.totalSteps}
						aria-valuenow={activeStep.stepNumber}
						aria-valuetext="Schritt {activeStep.stepNumber} von {activeStep.totalSteps}"
					>
						<div
							class="guide-progress-fill"
							style="width: {Math.round((activeStep.stepNumber / activeStep.totalSteps) * 100)}%"
						></div>
					</div>
				</div>

				<h2 id="guide-step-heading" class="guide-step-title">{activeStep.post.title}</h2>
				{#if activeStep.post.excerpt}
					<p class="article-deck">{activeStep.post.excerpt}</p>
				{/if}
				{#if activeStep.post.reviewed_at || activeStep.post.meta?.estimated_time}
					<p class="byline-sub">
						{#if activeStep.post.meta?.estimated_time}
							<span>Dauer: {activeStep.post.meta.estimated_time} · </span>
						{/if}
						<span>{activeStep.readingMinutes} Min. Lesezeit</span>
						{#if activeStep.post.reviewed_at}
							<span>
								· Zuletzt geprüft am
								<time datetime={activeStep.post.reviewed_at}>
									{formatReviewDateGerman(activeStep.post.reviewed_at)}
								</time>
							</span>
						{/if}
					</p>
				{/if}

				<div class="prose article-prose" bind:this={proseContainer}>
					{@html activeStep.bodyHtml}
				</div>

				<nav class="guide-step-nav" aria-label="Leitfaden-Navigation">
					<div class="guide-nav-slot">
						{#if activeStep.prevUrl}
							<a href={activeStep.prevUrl} class="btn btn--secondary">
								Vorheriger: {activeStep.prevTitle}
							</a>
						{/if}
					</div>
					<a href={activeStep.overviewUrl} class="guide-overview-link">Zur Übersicht</a>
					<div class="guide-nav-slot guide-nav-slot--right">
						{#if activeStep.nextUrl}
							<a href={activeStep.nextUrl} class="btn btn--primary">
								Nächster: {activeStep.nextTitle}
							</a>
						{:else}
							<a href={activeStep.overviewUrl} class="btn btn--primary">Leitfaden abschließen</a>
						{/if}
					</div>
				</nav>

				<footer class="article-signoff">
					<div class="signoff-row">
						<span>
							Lizenz:
							<a href={licenseInfo.url} target="_blank" rel="noopener noreferrer">
								{licenseInfo.name}
							</a>
						</span>
					</div>
					{#if post.ai_assist}
						<div class="signoff-row signoff-ai">
							<span>Transparenzhinweis: {aiAssistLabel(post.ai_assist)}.</span>
						</div>
					{/if}
				</footer>
			</section>
		{:else}
			{#if post.cover_image || post.slug === 'crowdsec-waf-hetzner-proxy-wireguard'}
				<figure class="article-figure">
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
				<section class="guide-overview" aria-labelledby="guide-steps-heading">
					<div class="guide-overview-head">
						<div>
							<h2 id="guide-steps-heading">Schritte in diesem Leitfaden</h2>
							<p class="guide-overview-meta">
								{guideSteps.length}
								{guideSteps.length === 1 ? 'Schritt' : 'Schritte'}
								{#if post.meta?.estimated_time}
									· Geschätzte Dauer: {post.meta.estimated_time}
								{/if}
							</p>
						</div>
						{#if guideSteps.length > 0}
							<a href={guideSteps[0].stepUrl} class="btn btn--primary">Leitfaden starten</a>
						{/if}
					</div>

					{#if guideSteps.length === 0}
						<p class="guide-empty">
							Für diesen Leitfaden sind aktuell noch keine veröffentlichten Schritte hinterlegt.
						</p>
					{:else}
						<ol class="guide-step-list">
							{#each guideSteps as step (step.slug)}
								<li class="guide-step-item">
									<span class="mono guide-step-num">
										{String(step.stepNumber).padStart(2, '0')}
									</span>
									<div class="guide-step-info">
										<a href={step.stepUrl} class="guide-step-link">{step.title}</a>
										{#if step.excerpt}
											<p class="guide-step-excerpt">{step.excerpt}</p>
										{/if}
									</div>
									<span class="mono guide-step-time">
										{step.estimated_time || `${step.readingMinutes} Min.`}
									</span>
								</li>
							{/each}
						</ol>
					{/if}
				</section>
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
					{#if post.bodyHtml.trim()}
						<div class="prose article-prose" bind:this={proseContainer}>
							{@html post.bodyHtml}
						</div>
					{/if}

					{#if post.sources && post.sources.length > 0}
						<section class="refs-section" aria-labelledby="sources-heading">
							<h2 id="sources-heading" class="refs-heading">Quellen &amp; Referenzen</h2>
							<ul class="refs-list">
								{#each post.sources as src (src)}
									{@const source = displaySource(src)}
									<li>
										{#if source.href}
											<a href={source.href} target="_blank" rel="noopener noreferrer">{source.text}</a>
										{:else}
											<span>{source.text}</span>
										{/if}
									</li>
								{/each}
							</ul>
						</section>
					{/if}

					{#if relatedPosts.length > 0}
						<section class="refs-section" aria-labelledby="related-heading">
							<h2 id="related-heading" class="refs-heading">Verwandte Inhalte</h2>
							<ul class="link-card-list">
								{#each relatedPosts as rel (rel.slug)}
									<li>
										<a href={rel.url} class="link-card">
											<span class="mono link-card-type">{SECTION_CONFIGS[rel.type].singular}</span>
											<span class="link-card-title">{rel.title}</span>
											{#if rel.excerpt}
												<span class="link-card-desc">{rel.excerpt}</span>
											{/if}
										</a>
									</li>
								{/each}
							</ul>
						</section>
					{/if}

					{#if backlinks.length > 0}
						<section class="refs-section" aria-labelledby="backlinks-heading">
							<h2 id="backlinks-heading" class="refs-heading">Wird erwähnt in</h2>
							<ul class="link-card-list">
								{#each backlinks as bl (bl.slug)}
									<li>
										<a href={bl.url} class="link-card">
											<span class="mono link-card-type">{SECTION_CONFIGS[bl.type].singular}</span>
											<span class="link-card-title">{bl.title}</span>
											{#if bl.excerpt}
												<span class="link-card-desc">{bl.excerpt}</span>
											{/if}
										</a>
									</li>
								{/each}
							</ul>
						</section>
					{/if}

					<footer class="article-signoff">
						<div class="signoff-row">
							<span>
								Lizenz:
								<a href={licenseInfo.url} target="_blank" rel="noopener noreferrer">
									{licenseInfo.name}
								</a>
							</span>
						</div>
						<div class="signoff-row">
							<span>
								Veröffentlicht im Thema
								<a href="/suche?topic={encodeURIComponent(post.topic)}">{post.topic}</a> · Neue
								Inhalte per <a href="/#rss">RSS-Feed</a> abonnieren.
							</span>
						</div>
						{#if post.ai_assist}
							<div class="signoff-row signoff-ai">
								<span>Transparenzhinweis: {aiAssistLabel(post.ai_assist)}.</span>
							</div>
						{/if}
					</footer>

					<nav class="article-nav" aria-label="Weitere Inhalte">
						<div class="art-nav-slot">
							{#if olderPost}
								<a href={olderPost.url} class="art-nav-link">
									<span class="mono art-nav-label">
										Vorheriger {section.singular}
										{#if olderPost.type === 'beitrag'}
											· {formatIssueNumber(olderPost.issue_number)}
										{/if}
									</span>
									<span class="art-nav-title">{olderPost.title}</span>
								</a>
							{/if}
						</div>

						<div class="art-nav-slot art-nav-slot--right">
							{#if newerPost}
								<a href={newerPost.url} class="art-nav-link art-nav-link--right">
									<span class="mono art-nav-label">
										Neuerer {section.singular}
										{#if newerPost.type === 'beitrag'}
											· {formatIssueNumber(newerPost.issue_number)}
										{/if}
									</span>
									<span class="art-nav-title">{newerPost.title}</span>
								</a>
							{:else}
								<a href={section.path} class="art-nav-overview">Alle {section.label}</a>
							{/if}
						</div>
					</nav>

					{#if olderPost && newerPost}
						<div class="art-nav-home-row">
							<a href={section.path} class="art-nav-overview">Alle {section.label}</a>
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
		{/if}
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

	.byline-name a {
		color: inherit;
		text-decoration: underline;
		text-decoration-color: var(--line-hairline);
		text-underline-offset: 3px;
	}

	.byline-name a:hover,
	.byline-name a:focus-visible {
		text-decoration-color: currentColor;
	}

	.byline-sub {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.review-overdue-badge {
		color: var(--status-draft);
		font-weight: 500;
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
	}

	.md-action:hover {
		border-color: var(--accent);
		color: var(--accent);
	}

	.edit-link {
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
		padding: 4px 0;
	}

	.legal-notice-box {
		padding: 14px 16px;
		border: 1px solid var(--line-control);
		border-left: 3px solid var(--status-draft);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 13.5px;
		line-height: 1.55;
		color: var(--ink-secondary);
	}

	.legal-notice-box strong {
		color: var(--ink-primary);
		font-size: 13.5px;
	}

	.spec-sheet {
		padding: 16px 18px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
	}

	.spec-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-4);
		margin: 0;
	}

	.spec-cell {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.spec-cell--wide {
		grid-column: 1 / -1;
	}

	.spec-cell dt {
		font-size: 11.5px;
		font-weight: 600;
		color: var(--ink-muted);
	}

	.spec-cell dd {
		margin: 0;
		font-size: 13.5px;
		line-height: 1.5;
		color: var(--ink-primary);
	}

	.spec-cell dd a {
		color: var(--accent);
	}

	.mitre-list {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.mitre-pair {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.mitre-chip {
		display: inline-flex;
		align-items: center;
		height: 24px;
		padding: 0 8px;
		border-radius: var(--radius-xs);
		border: 1px solid var(--accent);
		background-color: var(--accent-soft);
		font-size: 12px;
		font-weight: 500;
		color: var(--accent);
	}

	.mitre-ext {
		font-size: 11px;
		color: var(--ink-muted);
		text-decoration: underline;
	}

	.vorlage-download-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}

	.vorlage-download-path {
		font-size: 12px;
		color: var(--ink-muted);
	}

	/* Leitfaden (Issue #6) */
	.guide-overview {
		margin-top: var(--space-8);
		padding: var(--space-6);
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		max-width: var(--prose-max);
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.guide-overview-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
	}

	.guide-overview-head h2 {
		font-size: 18px;
		font-weight: 600;
	}

	.guide-overview-meta {
		font-size: 13px;
		color: var(--ink-muted);
		margin-top: 2px;
	}

	.guide-step-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
	}

	.guide-step-item {
		display: grid;
		grid-template-columns: 36px minmax(0, 1fr) auto;
		gap: var(--space-3);
		align-items: baseline;
		padding: 12px 0;
		border-top: 1px solid var(--line-hairline);
	}

	.guide-step-num {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--accent);
	}

	.guide-step-link {
		font-size: 15px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.guide-step-link:hover {
		color: var(--accent);
		text-decoration: underline;
	}

	.guide-step-excerpt {
		font-size: 13px;
		color: var(--ink-secondary);
		margin-top: 2px;
	}

	.guide-step-time {
		font-size: 12px;
		color: var(--ink-muted);
	}

	.guide-step-shell {
		margin-top: var(--space-8);
		max-width: var(--prose-max);
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
	}

	.guide-progress-card {
		padding: 14px 16px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.guide-progress-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}

	.guide-progress-label {
		font-size: 13px;
		font-weight: 600;
		color: var(--accent);
	}

	.guide-overview-link {
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
	}

	.guide-overview-link:hover {
		text-decoration: underline;
	}

	.guide-progress-bar {
		width: 100%;
		height: 6px;
		border-radius: 3px;
		background-color: var(--bg-raised);
		overflow: hidden;
	}

	.guide-progress-fill {
		height: 100%;
		background-color: var(--accent);
		transition: width 180ms var(--ease);
	}

	.guide-step-title {
		font-size: clamp(24px, 2.8vw, 32px);
		font-weight: 600;
		letter-spacing: -0.02em;
	}

	.guide-step-nav {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		padding-top: var(--space-6);
		border-top: 1px solid var(--line-hairline);
	}

	.guide-nav-slot {
		display: flex;
	}

	.guide-nav-slot--right {
		justify-content: flex-end;
	}

	/* Related & Backlinks (Issue #5) */
	.refs-section {
		margin-top: var(--space-10);
		padding-top: var(--space-6);
		border-top: 1px solid var(--line-hairline);
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.refs-heading {
		font-size: 16px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.refs-list {
		padding-left: var(--space-5);
		font-size: 14px;
		line-height: 1.6;
		color: var(--ink-secondary);
	}

	.refs-list a {
		color: var(--accent);
		word-break: break-word;
	}

	.link-card-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: var(--space-3);
	}

	.link-card {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 12px 14px;
		border: 1px solid var(--line-hairline);
		border-radius: var(--radius-sm);
		background-color: var(--bg-subtle);
		transition: border-color 140ms var(--ease);
	}

	.link-card:hover {
		border-color: var(--accent);
	}

	.link-card-type {
		font-size: 11px;
		font-weight: 500;
		color: var(--accent);
	}

	.link-card-title {
		font-size: 14.5px;
		font-weight: 600;
		color: var(--ink-primary);
	}

	.link-card-desc {
		font-size: 13px;
		color: var(--ink-secondary);
	}

	.article-figure {
		margin-top: var(--space-10);
		margin-bottom: var(--space-10);
		max-width: 960px;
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
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.article-signoff a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.signoff-ai {
		font-size: 12.5px;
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

	.article-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: var(--space-2);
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
	}

	.article-tag-chip:hover {
		border-color: var(--accent);
		color: var(--accent);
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
		.spec-grid {
			grid-template-columns: 1fr;
		}
		.article-nav,
		.guide-step-nav {
			flex-direction: column;
			align-items: stretch;
		}
		.art-nav-slot--right,
		.guide-nav-slot--right {
			justify-content: flex-start;
		}
		.art-nav-link--right {
			text-align: left;
		}
	}
</style>
