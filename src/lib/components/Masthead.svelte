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

	const NAV: Array<{ path: string; label: string; type?: ContentType }> = [
		{ path: '/posts', label: 'Beiträge', type: 'beitrag' },
		{ path: '/use-cases', label: 'Use Cases', type: 'use-case' },
		{ path: '/regeln', label: 'Regeln', type: 'regel' },
		{ path: '/vorlagen', label: 'Vorlagen', type: 'vorlage' },
		{ path: '/leitfaden', label: 'Leitfäden', type: 'leitfaden' },
		{ path: '/glossar', label: 'Glossar', type: 'glossar' },
		{ path: '/suche', label: 'Suche' },
		{ path: '/about', label: 'Über' }
	];
	const links = $derived(NAV.filter(({ type }) => !type || visibleSections.includes(type)));

	let menuOpen = $state(false);
	let dark = $state(false);
	let menuBtnEl: HTMLButtonElement | undefined = $state();

	$effect(() => {
		if (typeof document !== 'undefined') {
			dark = document.documentElement.getAttribute('data-theme') === 'dark';
		}
	});

	/** Pages below a section mark the section. */
	function current(path: string): 'page' | undefined {
		const { pathname } = page.url;
		return pathname === path || pathname.startsWith(`${path}/`) ? 'page' : undefined;
	}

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
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<header class="masthead">
	<div class="sig-rule" aria-hidden="true"></div>
	<div class="wrap masthead-inner">
		<a href="/" class="brand" aria-label="nyxta.dev Startseite">
			<NyxtaLogo size="sm" decorative />
		</a>

		<nav class="nav-desktop" aria-label="Hauptnavigation">
			{#each links as link (link.path)}
				<a href={link.path} class="nav-link" aria-current={current(link.path)}>{link.label}</a>
			{/each}
			<span class="nav-sep" aria-hidden="true"></span>
			<button
				type="button"
				class="theme-btn"
				onclick={toggleTheme}
				aria-pressed={dark}
				aria-label={dark ? 'Helles Papier aktivieren' : 'Dunklen Lesemodus aktivieren'}
				title={dark ? 'Helles Papier' : 'Dunkler Lesemodus'}
			>
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.6"
					aria-hidden="true"
				>
					{#if dark}
						<circle cx="12" cy="12" r="4" />
						<path
							d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
						/>
					{:else}
						<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
					{/if}
				</svg>
			</button>
			{#if session}
				<a href="/cms" class="nav-link nav-cms">Redaktion</a>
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
				<path
					d={menuOpen ? 'M5 5l10 10M15 5L5 15' : 'M3 5.5h14M3 10h14M3 14.5h14'}
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linecap="square"
				/>
			</svg>
		</button>
	</div>

	{#if menuOpen}
		<nav id="nav-mobile" class="nav-mobile" aria-label="Mobile Navigation">
			<div class="wrap nav-mobile-inner">
				{#each [...links, { path: '/kontakt', label: 'Kontakt' }] as link (link.path)}
					<a href={link.path} aria-current={current(link.path)} onclick={() => (menuOpen = false)}>
						{link.label}
					</a>
				{/each}
				{#if session}
					<a href="/cms" class="nav-cms" onclick={() => (menuOpen = false)}>Redaktion</a>
				{/if}
				<button type="button" aria-pressed={dark} onclick={toggleTheme}>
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

	/* The ring and the icon stand on the page edges, not the empty space around them. */
	.brand {
		display: inline-flex;
		align-items: center;
		min-width: 0;
		min-height: 36px;
		margin-left: -3px;
	}

	.theme-btn:last-child {
		margin-right: -10px;
	}

	.nav-desktop {
		display: flex;
		align-items: center;
		gap: var(--space-5);
	}

	.nav-link {
		position: relative;
		padding: 6px 0;
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--ink-secondary);
		white-space: nowrap;
		transition: color 140ms var(--ease);
	}

	.nav-link:hover,
	.nav-link[aria-current] {
		color: var(--ink-primary);
	}

	.nav-link[aria-current]::after {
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

	.nav-cms,
	.nav-cms:hover {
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
		padding-top: var(--space-2);
		padding-bottom: var(--space-3);
	}

	.nav-mobile-inner a,
	.nav-mobile-inner button {
		position: relative;
		min-height: 44px;
		display: flex;
		align-items: center;
		padding: 0;
		font-size: var(--text-md);
		font-weight: 500;
		text-align: left;
		border: 0;
		background: none;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.nav-mobile-inner a[aria-current],
	.nav-mobile-inner .nav-cms {
		color: var(--accent);
	}

	/* Same mark as in the table of contents, it stands outside the text edge. */
	.nav-mobile-inner a[aria-current]::before {
		content: '';
		position: absolute;
		inset: var(--space-2) auto var(--space-2) -14px;
		width: 2px;
		background-color: var(--accent);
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
