import { describe, expect, it } from 'vitest';

import { withEntryIds } from './LogEntryId.js';

const line = (message: string, timestamp = '2026-10-24T10:00:00.000Z') => ({
	timestamp,
	level: 'info',
	stepId: 'plan',
	message,
});

describe('withEntryIds', () => {
	it('keeps the id of a line when the lines before it are filtered out', () => {
		const all = withEntryIds([line('a'), line('b'), line('GET /api', '2026-10-24T10:00:02.000Z')]);
		const filtered = withEntryIds([line('GET /api', '2026-10-24T10:00:02.000Z')]);
		expect(filtered[0]!.id).toBe(all[2]!.id);
	});

	it('gives every line of a page a distinct id, even two identical lines', () => {
		const ids = withEntryIds([line('same'), line('same'), line('other')]).map(entry => entry.id);
		expect(new Set(ids).size).toBe(3);
	});

	it('keeps the other fields', () => {
		expect(withEntryIds([line('a')])[0]).toMatchObject(line('a'));
	});
});
