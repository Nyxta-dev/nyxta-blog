import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachGlossaryCard, placeCard } from './glossaryCard';

describe('placeCard', () => {
	const card = { width: 320, height: 160 };
	const desktop = { width: 1280, height: 800 };

	it('sits below the link when there is room', () => {
		expect(placeCard({ left: 200, top: 100, bottom: 120 }, card, desktop)).toEqual({ left: 200, top: 128 });
	});

	it('flips above the link near the bottom edge', () => {
		expect(placeCard({ left: 200, top: 700, bottom: 720 }, card, desktop)).toEqual({ left: 200, top: 532 });
	});

	it('keeps a margin to the left and right edge', () => {
		expect(placeCard({ left: 1200, top: 100, bottom: 120 }, card, desktop).left).toBe(944);
		expect(placeCard({ left: -40, top: 100, bottom: 120 }, card, desktop).left).toBe(16);
		expect(placeCard({ left: 300, top: 100, bottom: 120 }, { width: 288, height: 160 }, { width: 320, height: 640 }).left).toBe(16);
	});

	it('stays inside a viewport that is too low for either side', () => {
		const low = { width: 640, height: 260 };
		expect(placeCard({ left: 20, top: 120, bottom: 140 }, card, low).top).toBe(84);
		expect(placeCard({ left: 20, top: 120, bottom: 140 }, { width: 320, height: 400 }, low).top).toBe(16);
	});
});

describe('attachGlossaryCard', () => {
	class FakeElement extends EventTarget {
		focusVisible = false;
		hovered = false;
		constructor(private readonly isLink = false) {
			super();
		}
		closest() {
			return this.isLink ? this : null;
		}
		matches(selector: string) {
			return selector === ':hover' ? this.hovered : this.focusVisible;
		}
		contains(node: unknown) {
			return node === this;
		}
	}

	const doc = new EventTarget();
	let container: FakeElement & { ownerDocument?: EventTarget };
	let siem: FakeElement;
	let soar: FakeElement;
	let card: FakeElement;
	let shown: FakeElement | null;
	let controller: ReturnType<typeof attachGlossaryCard>;

	function fire(target: FakeElement, type: string, props: Record<string, unknown> = {}) {
		let prevented = false;
		for (const node of target === card ? [doc] : [container, doc]) {
			const event = new Event(type, { cancelable: true });
			for (const [key, value] of Object.entries({ target, relatedTarget: null, ...props })) {
				Object.defineProperty(event, key, { value });
			}
			node.dispatchEvent(event);
			prevented ||= event.defaultPrevented;
		}
		return prevented;
	}

	function tap(target: FakeElement) {
		fire(target, 'pointerover', { pointerType: 'touch' });
		fire(target, 'pointerdown', { pointerType: 'touch' });
		fire(target, 'pointerout', { pointerType: 'touch' });
		fire(target, 'focusin');
		return fire(target, 'click');
	}

	beforeEach(() => {
		vi.useFakeTimers();
		container = Object.assign(new FakeElement(), { ownerDocument: doc });
		siem = new FakeElement(true);
		soar = new FakeElement(true);
		card = new FakeElement();
		shown = null;
		controller = attachGlossaryCard(container as unknown as HTMLElement, {
			card: () => (shown ? (card as unknown as HTMLElement) : undefined),
			show: (link) => (shown = link as unknown as FakeElement),
			hide: () => (shown = null)
		});
	});

	afterEach(() => {
		controller.destroy();
		vi.useRealTimers();
	});

	it('opens on hover and stays open while the pointer moves onto the card', () => {
		fire(siem, 'pointerover', { pointerType: 'mouse' });
		expect(shown).toBeNull();
		vi.runAllTimers();
		expect(shown).toBe(siem);

		fire(siem, 'pointerout', { pointerType: 'mouse' });
		controller.hold();
		vi.runAllTimers();
		expect(shown).toBe(siem);

		controller.release();
		vi.runAllTimers();
		expect(shown).toBeNull();
	});

	it('never blocks a mouse click or Enter', () => {
		fire(siem, 'pointerdown', { pointerType: 'mouse' });
		expect(fire(siem, 'click')).toBe(false);

		fire(siem, 'pointerdown', { pointerType: 'touch' });
		fire(siem, 'keydown', { key: 'Enter' });
		expect(fire(siem, 'click')).toBe(false);
	});

	it('opens on the first tap and follows the link on the second', () => {
		expect(tap(siem)).toBe(true);
		expect(shown).toBe(siem);
		vi.runAllTimers();
		expect(shown).toBe(siem);
		expect(tap(siem)).toBe(false);
	});

	it('switches between terms and closes on a tap outside, but not on the card', () => {
		tap(siem);
		expect(tap(soar)).toBe(true);
		expect(shown).toBe(soar);
		fire(card, 'pointerdown', { pointerType: 'touch' });
		expect(shown).toBe(soar);
		fire(new FakeElement(), 'pointerdown', { pointerType: 'touch' });
		expect(shown).toBeNull();
	});

	it('opens on keyboard focus only and closes with Escape or when focus leaves', () => {
		fire(siem, 'focusin');
		expect(shown).toBeNull();

		siem.focusVisible = true;
		fire(siem, 'focusin');
		expect(shown).toBe(siem);
		fire(siem, 'pointerout', { pointerType: 'mouse' });
		vi.runAllTimers();
		expect(shown).toBe(siem);
		fire(siem, 'keydown', { key: 'Escape' });
		expect(shown).toBeNull();

		fire(siem, 'focusin');
		fire(siem, 'focusout');
		expect(shown).toBeNull();
	});

	it('closes and stops listening when it is destroyed', () => {
		tap(siem);
		controller.destroy();
		expect(shown).toBeNull();
		expect(tap(siem)).toBe(false);
		siem.focusVisible = true;
		fire(siem, 'focusin');
		fire(siem, 'pointerover', { pointerType: 'mouse' });
		vi.runAllTimers();
		expect(shown).toBeNull();
	});
});
