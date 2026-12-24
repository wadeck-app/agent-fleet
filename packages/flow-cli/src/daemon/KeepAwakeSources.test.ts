import { describe, expect, it, vi } from 'vitest';

import type { KeepAwake } from './KeepAwake.js';
import { KeepAwakeSources } from './KeepAwakeSources.js';

function build() {
	const keepAwake = { setActiveCount: vi.fn(), dispose: vi.fn() } satisfies KeepAwake;
	const sources = new KeepAwakeSources(keepAwake);
	const counts = (): number[] => keepAwake.setActiveCount.mock.calls.map(([count]) => count as number);
	return { sources, keepAwake, counts };
}

describe('KeepAwakeSources', () => {
	it('passes the sum of both sources', () => {
		const { sources, counts } = build();

		sources.setRunning(1);
		sources.setAwaitingRunEnd(2);
		sources.setRunning(0);

		expect(counts()).toEqual([1, 3, 2]);
	});

	it('stays above 0 while a run is awaiting its end after leaving the registry', () => {
		const { sources, counts } = build();

		// The coordinator counts the run before the registry removes it: no gap.
		sources.setRunning(1);
		sources.setAwaitingRunEnd(1);
		sources.setRunning(0);
		expect(counts().at(-1)).toBe(1);

		sources.setAwaitingRunEnd(0);
		expect(counts().at(-1)).toBe(0);
	});

	it('forwards dispose', () => {
		const { sources, keepAwake } = build();

		sources.dispose();

		expect(keepAwake.dispose).toHaveBeenCalledTimes(1);
	});
});
