<script lang="ts">
	import { onMount, type Snippet } from 'svelte';

	let {
		title,
		busy = false,
		onClose,
		children
	}: {
		title: string;
		/** Keeps Esc from closing the dialog while something is being saved. */
		busy?: boolean;
		onClose: () => void;
		children: Snippet;
	} = $props();

	const titleId = $props.id();
	let dialogEl: HTMLDialogElement;

	// A native modal keeps the focus inside and returns it when closed.
	onMount(() => {
		dialogEl.showModal();
		dialogEl.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
	});

	export function close() {
		dialogEl.close();
	}

	/** Esc on the page would also close the panels behind the dialog. Saving stays possible. */
	function keepFromPage(e: KeyboardEvent) {
		if (e.key.toLowerCase() !== 's') e.stopPropagation();
	}
</script>

<dialog
	bind:this={dialogEl}
	class="dialog"
	aria-labelledby={titleId}
	onkeydown={keepFromPage}
	oncancel={(e) => busy && e.preventDefault()}
	onclose={onClose}
>
	<header class="dialog-head">
		<h2 id={titleId}>{title}</h2>
		<button
			type="button"
			class="dialog-close"
			aria-label="Schließen"
			onclick={() => !busy && close()}>×</button
		>
	</header>
	<div class="dialog-body">
		{@render children()}
	</div>
</dialog>

<style>
	.dialog {
		width: min(560px, calc(100vw - 32px));
		max-width: none;
		max-height: 85dvh;
		margin: auto;
		padding: 0;
		flex-direction: column;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-md);
		background-color: var(--bg-page);
		color: var(--ink-primary);
		overflow: hidden;
	}

	.dialog[open] {
		display: flex;
	}

	.dialog::backdrop {
		background-color: rgba(16, 18, 22, 0.48);
	}

	.dialog-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 18px;
		border-bottom: 1px solid var(--line-hairline);
	}

	.dialog-head h2 {
		font-size: 15px;
		font-weight: 600;
	}

	.dialog-close {
		width: 28px;
		height: 28px;
		border: 0;
		background: transparent;
		font-size: 20px;
		color: var(--ink-muted);
		cursor: pointer;
	}

	.dialog-body {
		padding: 16px 18px;
		overflow-y: auto;
	}
</style>
