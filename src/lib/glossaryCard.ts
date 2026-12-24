export const GLOSSARY_LINK = 'a.glossary-autolink[data-glossary-term]';

const OPEN_DELAY = 120;
const CLOSE_DELAY = 200;
const GAP = 8;
const MARGIN = 16;

interface Size {
	width: number;
	height: number;
}

/** Below the link if there is room, otherwise above it, and always inside the viewport. */
export function placeCard(
	anchor: { left: number; top: number; bottom: number },
	card: Size,
	viewport: Size
): { left: number; top: number } {
	const clamp = (value: number, size: number, available: number) =>
		Math.max(MARGIN, Math.min(value, available - size - MARGIN));
	const below = anchor.bottom + GAP;
	const above = anchor.top - GAP - card.height;
	const flip = below + card.height > viewport.height - MARGIN && above >= MARGIN;
	return {
		left: clamp(anchor.left, card.width, viewport.width),
		top: clamp(flip ? above : below, card.height, viewport.height)
	};
}

export interface GlossaryCardView {
	card: () => HTMLElement | undefined;
	show: (link: HTMLAnchorElement, pointerY?: number) => void;
	hide: () => void;
}

export function attachGlossaryCard(container: HTMLElement, view: GlossaryCardView) {
	const doc = container.ownerDocument;
	const attached = new AbortController();
	let whileOpen: AbortController | null = null;
	let current: HTMLAnchorElement | null = null;
	let byKeyboard = false;
	let tap: { link: HTMLAnchorElement; wasOpen: boolean } | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const linkAt = (target: EventTarget | null) =>
		(target as Element | null)?.closest?.<HTMLAnchorElement>(GLOSSARY_LINK) ?? null;
	const inCard = (target: EventTarget | null) =>
		Boolean(target && view.card()?.contains(target as Node));

	function schedule(run: () => void, delay: number) {
		clearTimeout(timer);
		timer = setTimeout(run, delay);
	}

	function close() {
		clearTimeout(timer);
		whileOpen?.abort();
		whileOpen = null;
		byKeyboard = false;
		if (!current) return;
		current = null;
		view.hide();
	}

	function open(link: HTMLAnchorElement, pointerY?: number) {
		clearTimeout(timer);
		if (current === link) return;
		current = link;
		if (!whileOpen) {
			whileOpen = new AbortController();
			const { signal } = whileOpen;
			doc.addEventListener('keydown', (e) => e.key === 'Escape' && close(), { signal });
			doc.addEventListener(
				'pointerdown',
				(e) => {
					if (linkAt(e.target) !== current && !inCard(e.target)) close();
				},
				{ signal }
			);
		}
		view.show(link, pointerY);
	}

	function hold() {
		clearTimeout(timer);
	}

	function release() {
		schedule(() => {
			if (!byKeyboard) close();
		}, CLOSE_DELAY);
	}

	const { signal } = attached;

	container.addEventListener(
		'pointerover',
		(e) => {
			const link = linkAt(e.target);
			if (!link || e.pointerType !== 'mouse') return;
			if (link === current) return hold();
			schedule(() => {
				byKeyboard = false;
				open(link, e.clientY);
			}, OPEN_DELAY);
		},
		{ signal }
	);
	container.addEventListener(
		'pointerout',
		(e) => {
			const link = linkAt(e.target);
			if (!link || e.pointerType !== 'mouse' || link.contains(e.relatedTarget as Node | null)) return;
			release();
		},
		{ signal }
	);

	container.addEventListener(
		'focusin',
		(e) => {
			const link = linkAt(e.target);
			if (!link?.matches(':focus-visible')) return;
			byKeyboard = true;
			open(link);
		},
		{ signal }
	);
	container.addEventListener(
		'focusout',
		(e) => {
			if (!byKeyboard || linkAt(e.target) !== current) return;
			if (inCard(e.relatedTarget) || view.card()?.matches(':hover')) byKeyboard = false;
			else close();
		},
		{ signal }
	);

	// A tap also focuses the link before the click arrives, so what counts is
	// whether the card was already open when the finger came down.
	container.addEventListener(
		'pointerdown',
		(e) => {
			const link = linkAt(e.target);
			tap = link && e.pointerType !== 'mouse' ? { link, wasOpen: link === current } : null;
		},
		{ signal }
	);
	for (const type of ['pointercancel', 'keydown']) {
		container.addEventListener(type, () => (tap = null), { signal });
	}
	container.addEventListener(
		'click',
		(e) => {
			const link = linkAt(e.target);
			if (link && tap?.link === link && !tap.wasOpen) {
				e.preventDefault();
				open(link, e.clientY);
			}
			tap = null;
		},
		{ signal }
	);

	return {
		hold,
		release,
		close,
		destroy() {
			close();
			attached.abort();
		}
	};
}
