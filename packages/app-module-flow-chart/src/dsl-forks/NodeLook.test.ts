import { describe, expect, it } from 'vitest';

import type { NodeLookKey } from '../commons/NodeLookKey.js';
import { nodeLook } from './NodeLook.js';

const KEYS: readonly NodeLookKey[] = ['completed', 'failed', 'running', 'pending', 'none', 'skipped', 'not-reached'];

describe('nodeLook', () => {
	it.each([
		['completed', 'success'],
		['failed', 'danger'],
		['running', 'primary'],
		['pending', 'border'],
		['none', 'surface'],
		['skipped', 'border-dashed'],
		['not-reached', 'border-dashed'],
	] as const)('%s uses %s', (key, token) => {
		expect(nodeLook(key).nodeClass).toContain(token);
	});

	it('uses only design-system tokens, never a raw color', () => {
		for (const key of KEYS) {
			const { nodeClass, badgeClass } = nodeLook(key);
			expect(`${nodeClass} ${badgeClass}`).not.toMatch(
				/\b(?:bg|text|border|ring)-(?:red|green|blue|gray|slate|yellow|white|black)/
			);
			expect(`${nodeClass} ${badgeClass}`).not.toMatch(/#[0-9a-f]{3,6}|rgb/i);
		}
	});
});
