import '@testing-library/jest-dom/vitest';

// jsdom has no layout engine; xyflow measures its container and nodes with these APIs.
class ResizeObserverStub {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
}
globalThis.ResizeObserver = ResizeObserverStub;

class DomMatrixReadOnlyStub {
	m22: number;
	constructor(transform?: string) {
		const scale = /scale\(([\d.]+)\)/.exec(transform ?? '')?.[1];
		this.m22 = scale === undefined ? 1 : Number(scale);
	}
}
globalThis.DOMMatrixReadOnly = DomMatrixReadOnlyStub as unknown as typeof DOMMatrixReadOnly;

Object.defineProperties(HTMLElement.prototype, {
	offsetWidth: { configurable: true, get: () => 1000 },
	offsetHeight: { configurable: true, get: () => 600 },
});

// jsdom has no PointerEvent: without it a fired pointer event loses clientX / pointerId, which the resize handle reads.
if (typeof globalThis.PointerEvent === 'undefined') {
	class PointerEventStub extends MouseEvent {
		pointerId: number;
		constructor(type: string, init: PointerEventInit = {}) {
			super(type, init);
			this.pointerId = init.pointerId ?? 0;
		}
	}
	globalThis.PointerEvent = PointerEventStub as unknown as typeof PointerEvent;
}

// jsdom has no pointer capture; the resize handle captures the pointer on press. The stub remembers which element holds it.
const capturedPointers = new WeakMap<Element, Set<number>>();
Object.defineProperties(Element.prototype, {
	setPointerCapture: {
		configurable: true,
		writable: true,
		value(this: Element, pointerId: number) {
			capturedPointers.set(this, (capturedPointers.get(this) ?? new Set()).add(pointerId));
		},
	},
	hasPointerCapture: {
		configurable: true,
		writable: true,
		value(this: Element, pointerId: number) {
			return capturedPointers.get(this)?.has(pointerId) ?? false;
		},
	},
	releasePointerCapture: {
		configurable: true,
		writable: true,
		value(this: Element, pointerId: number) {
			capturedPointers.get(this)?.delete(pointerId);
		},
	},
});
