<script lang="ts">
	import { page } from '$app/state';
	import type { PublicSession } from '#lib/server/auth';
	import { CONTENT_TYPES, type ContentType } from '#lib/contentModel';
	import NyxtaLogo from './NyxtaLogo.svelte';

	let {
		session,
		visibleSections = [...CONTENT_TYPES]
	}: {
		session: PublicSession | null;
		visibleSections?: ContentType[];
	} = $props();

	const visibleSet = $derived(new Set<ContentType>(visibleSections));

	let menuOpen = $state(false);
	let dark = $state(false);
	let menuBtnEl: HTMLButtonElement | undefined = $state();

	$effect(() => {
		if (typeof document !== 'undefined') {
			dark = document.documentElement.getAttribute('data-theme') === 'dark';
		}
	});

	function toggleTheme() {
		dark = !dark;
		const next = dark ? 'dark' : 'light';
		document.documentElement.setAttribute('data-theme', next);
		try {
			localStorage.setItem('nyxta-blog-theme', next);
		} catch {}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && menuOpen) {
			menuOpen = false;
			menuBtnEl?.focus();
		}
	}

	const path = $derived(page.url.pathname);
	const isPosts = $derived(path === '/posts' || path.startsWith('/posts/'));
	const isGlossar = $derived(path === '/glossar' || path.startsWith('/glossar/'));
	const isUseCases = $derived(path === '/use-cases' || path.startsWith('/use-cases/'));
	const isRegeln = $derived(path === '/regeln' || path.startsWith('/regeln/'));
	const isVorlagen = $derived(path === '/vorlagen' || path.startsWith('/vorlagen/'));
	const isLeitfaden = $derived(path === '/leitfaden' || path.startsWith('/leitfaden/'));
	const isSearch = $derived(path === '/suche');
	const isAbout = $derived(path === '/about');
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<header class="masthead">
	<div class="sig-rule" aria-hidden="true"></div>
	<div class="wrap masthead-inner">
		<a href="/" class="brand" aria-label="nyxta.dev Startseite">
			<NyxtaLogo size="sm" decorative />
		</a>

		<nav class="nav-desktop" aria-label="Hauptnavigation">
			{#if visibleSet.has('beitrag')}
				<a
					href="/posts"
					class="nav-link"
					class:nav-link--active={isPosts}
					aria-current={isPosts ? 'page' : undefined}
				>
					Beiträge
				</a>
			{/if}
			{#if visibleSet.has('use-case')}
				<a
					href="/use-cases"
					class="nav-link"
					class:nav-link--active={isUseCases}
					aria-current={isUseCases ? 'page' : undefined}
				>
					Use Cases
				</a>
			{/if}
			{#if visibleSet.has('regel')}
				<a
					href="/regeln"
					class="nav-link"
					class:nav-link--active={isRegeln}
					aria-current={isRegeln ? 'page' : undefined}
				>
					Regeln
				</a>
			{/if}
			{#if visibleSet.has('vorlage')}
				<a
					href="/vorlagen"
					class="nav-link"
					class:nav-link--active={isVorlagen}
					aria-current={isVorlagen ? 'page' : undefined}
				>
					Vorlagen
				</a>
			{/if}
			{#if visibleSet.has('leitfaden')}
				<a
					href="/leitfaden"
					class="nav-link"
					class:nav-link--active={isLeitfaden}
					aria-current={isLeitfaden ? 'page' : undefined}
				>
					Leitfäden
				</a>
			{/if}
			{#if visibleSet.has('glossar')}
				<a
					href="/glossar"
					class="nav-link"
					class:nav-link--active={isGlossar}
					aria-current={isGlossar ? 'page' : undefined}
				>
					Glossar
				</a>
			{/if}
			<a
				href="/suche"
				class="nav-link"
				class:nav-link--active={isSearch}
				aria-current={isSearch ? 'page' : undefined}
			>
				Suche
			</a>
			<a
				href="/about"
				class="nav-link"
				class:nav-link--active={isAbout}
				aria-current={isAbout ? 'page' : undefined}
			>
				Über
			</a>
			<span class="nav-sep" aria-hidden="true"></span>
			<button
				type="button"
				class="theme-btn"
				onclick={toggleTheme}
				aria-pressed={dark}
				aria-label={dark ? 'Helles Papier aktivieren' : 'Dunklen Lesemodus aktivieren'}
				title={dark ? 'Helles Papier' : 'Dunkler Lesemodus'}
			>
				{#if dark}
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="1.6"
						aria-hidden="true"
					>
						<circle cx="12" cy="12" r="4" />
						<path
							d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
						/>
					</svg>
				{:else}
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="1.6"
						aria-hidden="true"
					>
						<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
					</svg>
				{/if}
			</button>
			{#if session}
				<a href="/cms" class="nav-cms">Redaktion</a>
			{/if}
		</nav>

		<button
			bind:this={menuBtnEl}
			type="button"
			class="menu-toggle"
			aria-expanded={menuOpen}
			aria-controls="nav-mobile"
			aria-label={menuOpen ? 'Menü schließen' : 'Menü öffnen'}
			onclick={() => (menuOpen = !menuOpen)}
		>
			<svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
				{#if menuOpen}
					<path
						d="M5 5l10 10M15 5L5 15"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linecap="square"
					/>
				{:else}
					<path
						d="M3 5.5h14M3 10h14M3 14.5h14"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linecap="square"
					/>
				{/if}
			</svg>
		</button>
	</div>

	{#if menuOpen}
		<nav id="nav-mobile" class="nav-mobile" aria-label="Mobile Navigation">
			<div class="wrap nav-mobile-inner">
				{#if visibleSet.has('beitrag')}
					<a href="/posts" class:nav-mobile-active={isPosts} onclick={() => (menuOpen = false)}>
						Beiträge
					</a>
				{/if}
				{#if visibleSet.has('use-case')}
					<a href="/use-cases" class:nav-mobile-active={isUseCases} onclick={() => (menuOpen = false)}>
						Use Cases
					</a>
				{/if}
				{#if visibleSet.has('regel')}
					<a href="/regeln" class:nav-mobile-active={isRegeln} onclick={() => (menuOpen = false)}>
						Regeln
					</a>
				{/if}
				{#if visibleSet.has('vorlage')}
					<a href="/vorlagen" class:nav-mobile-active={isVorlagen} onclick={() => (menuOpen = false)}>
						Vorlagen
					</a>
				{/if}
				{#if visibleSet.has('leitfaden')}
					<a href="/leitfaden" class:nav-mobile-active={isLeitfaden} onclick={() => (menuOpen = false)}>
						Leitfäden
					</a>
				{/if}
				{#if visibleSet.has('glossar')}
					<a href="/glossar" class:nav-mobile-active={isGlossar} onclick={() => (menuOpen = false)}>
						Glossar
					</a>
				{/if}
				<a href="/suche" class:nav-mobile-active={isSearch} onclick={() => (menuOpen = false)}>
					Suche
				</a>
				<a href="/about" class:nav-mobile-active={isAbout} onclick={() => (menuOpen = false)}>
					Über
				</a>
				<a href="/kontakt" onclick={() => (menuOpen = false)}>Kontakt</a>
				{#if session}
					<a href="/cms" class="nav-cms" onclick={() => (menuOpen = false)}>Redaktion</a>
				{/if}
				<button
					type="button"
					class="nav-mobile-theme"
					aria-pressed={dark}
					onclick={toggleTheme}
				>
					{dark ? 'Helles Papier aktivieren' : 'Dunkler Lesemodus'}
				</button>
			</div>
		</nav>
	{/if}
</header>

<style>
	.masthead {
		background-color: var(--bg-page);
		border-bottom: 1px solid var(--line-hairline);
	}

	.masthead-inner {
		height: 64px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
	}

	.brand {
		display: inline-flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
		min-height: 36px;
	}

	.nav-desktop {
		display: flex;
		align-items: center;
		gap: 18px;
	}

	.nav-link {
		position: relative;
		padding: 6px 0;
		font-size: 13px;
		font-weight: 500;
		color: var(--ink-secondary);
		white-space: nowrap;
		transition: color 140ms var(--ease);
	}

	.nav-link:hover {
		color: var(--ink-primary);
	}

	.nav-link--active {
		color: var(--ink-primary);
	}

	.nav-link--active::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 2px;
		background-color: var(--accent);
	}

	.nav-sep {
		width: 1px;
		height: 16px;
		background-color: var(--line-hairline);
	}

	.theme-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.theme-btn:hover {
		background-color: var(--bg-subtle);
		color: var(--ink-primary);
	}

	.nav-cms {
		padding: 6px 0;
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
	}

	.menu-toggle {
		display: none;
		width: 44px;
		height: 44px;
		align-items: center;
		justify-content: center;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--ink-primary);
		cursor: pointer;
	}

	.nav-mobile {
		border-top: 1px solid var(--line-hairline);
		background-color: var(--bg-page);
	}

	.nav-mobile-inner {
		display: flex;
		flex-direction: column;
		padding-top: var(--space-3);
		padding-bottom: var(--space-4);
		gap: var(--space-1);
	}

	.nav-mobile-inner a,
	.nav-mobile-theme {
		min-height: 44px;
		display: flex;
		align-items: center;
		padding: 8px 0;
		font-size: 14px;
		font-weight: 500;
		text-align: left;
		border: 0;
		background: none;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.nav-mobile-active {
		color: var(--accent) !important;
	}

	.nav-link:focus-visible,
	.theme-btn:focus-visible,
	.nav-cms:focus-visible,
	.menu-toggle:focus-visible,
	.nav-mobile-inner a:focus-visible,
	.nav-mobile-theme:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 960px) {
		.masthead-inner {
			height: 60px;
		}
		.nav-desktop {
			display: none;
		}
		.menu-toggle {
			display: inline-flex;
		}
	}
</style>
