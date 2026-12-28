export async function copyText(text: string): Promise<boolean> {
	if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// Fall through to legacy selection copy
		}
	}
	if (typeof document === 'undefined') return false;
	const ta = document.createElement('textarea');
	ta.value = text;
	ta.setAttribute('readonly', '');
	ta.style.position = 'fixed';
	ta.style.opacity = '0';
	document.body.appendChild(ta);
	ta.select();
	let ok = false;
	try {
		ok = document.execCommand('copy');
	} catch {
		ok = false;
	}
	document.body.removeChild(ta);
	return ok;
}

export function attachCodeCopy(
	container: HTMLElement,
	onStatus?: (message: string) => void
): () => void {
	async function handleClick(e: Event) {
		const target = e.target as HTMLElement | null;
		const btn = target?.closest<HTMLButtonElement>('[data-copy-code]');
		if (!btn) return;
		const defaultLabel = btn.dataset.copyLabel || 'Kopieren';
		const isCustom = Boolean(btn.dataset.copyLabel);
		const code = btn.closest('.code-frame')?.querySelector('pre code')?.textContent ?? '';
		const ok = await copyText(code);
		if (!ok) {
			btn.textContent = 'Fehler';
			onStatus?.(
				isCustom
					? 'Anweisungen konnten nicht kopiert werden.'
					: 'Codeblock konnte nicht kopiert werden.'
			);
			window.setTimeout(() => {
				btn.textContent = defaultLabel;
			}, 2000);
			return;
		}
		btn.textContent = 'Kopiert';
		btn.classList.add('code-copy-btn--copied');
		onStatus?.(
			isCustom
				? 'Anweisungen in die Zwischenablage kopiert.'
				: 'Codeblock in die Zwischenablage kopiert.'
		);
		window.setTimeout(() => {
			btn.textContent = defaultLabel;
			btn.classList.remove('code-copy-btn--copied');
		}, 1800);
	}
	container.addEventListener('click', handleClick);
	return () => container.removeEventListener('click', handleClick);
}
