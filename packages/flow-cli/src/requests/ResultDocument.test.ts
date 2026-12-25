import { describe, expect, it } from 'vitest';

import { ResultDocument, type ResultInput } from './ResultDocument.js';

function input(overrides: Partial<ResultInput> = {}): ResultInput {
	return {
		requestId: 'r1',
		status: 'completed',
		comment: 'Run e1 completed.',
		executionId: 'e1',
		by: 'mac-m2',
		finishedAt: '2026-12-25T11:03:00Z',
		...overrides,
	};
}

describe('ResultDocument.build', () => {
	it('builds the documented shape', () => {
		const result = ResultDocument.build(input({ outputs: { report: 'ok' }, ref: { kind: 'task' } }));
		expect(result).toEqual({
			v: 1,
			kind: 'flow-result',
			requestId: 'r1',
			status: 'completed',
			comment: 'Run e1 completed.',
			executionId: 'e1',
			outputs: { report: 'ok' },
			ref: { kind: 'task' },
			by: 'mac-m2',
			finishedAt: '2026-12-25T11:03:00Z',
		});
	});

	it('builds a refused result without executionId and serializes it as JSON', () => {
		const result = ResultDocument.build(input({ status: 'refused', executionId: undefined, comment: 'Unknown flow. Fix: x.' }));
		expect('executionId' in result).toBe(false);
		expect(JSON.parse(ResultDocument.serialize(result)).status).toBe('refused');
	});

	it.each(['completed', 'failed', 'cancelled'] as const)('requires an executionId for %s', status => {
		expect(() => ResultDocument.build(input({ status, executionId: undefined }))).toThrow(/requires the executionId/);
	});

	it('rejects an executionId on a refused result', () => {
		expect(() => ResultDocument.build(input({ status: 'refused' }))).toThrow(/must not carry an executionId/);
	});

	it('rejects an unknown status, an empty comment, an empty by and a bad finishedAt', () => {
		expect(() => ResultDocument.build(input({ status: 'weird' as never }))).toThrow(/unknown status/);
		expect(() => ResultDocument.build(input({ comment: '' }))).toThrow(/comment is empty/);
		expect(() => ResultDocument.build(input({ by: '' }))).toThrow(/"by"/);
		expect(() => ResultDocument.build(input({ finishedAt: 'now' }))).toThrow(/finishedAt/);
	});

	it('keeps a comment of exactly 2000 characters and truncates longer ones to 2000 with an ellipsis', () => {
		expect(ResultDocument.build(input({ comment: 'c'.repeat(2000) })).comment).toHaveLength(2000);
		const truncated = ResultDocument.build(input({ comment: 'c'.repeat(5000) })).comment;
		expect(truncated).toHaveLength(2000);
		expect(truncated.endsWith('\u2026')).toBe(true);
	});

	it('keeps outputs of exactly 8 KiB untouched', () => {
		const result = ResultDocument.build(input({ outputs: { a: 'x'.repeat(8192) } }));
		expect(result.outputs?.a).toHaveLength(8192);
		expect(result.comment).toBe('Run e1 completed.');
	});

	it('truncates outputs over 8 KiB in total, drops later values, and says so in the comment', () => {
		const result = ResultDocument.build(input({ outputs: { a: 'x'.repeat(6000), b: 'y'.repeat(6000), c: 'z' } }));
		expect(result.outputs?.a).toHaveLength(6000);
		expect(result.outputs?.b).toHaveLength(8192 - 6000);
		expect(result.outputs).not.toHaveProperty('c');
		expect(result.comment).toMatch(/outputs truncated to 8192 bytes/);
	});

	it('counts bytes, not characters, and never ends on half a character', () => {
		const result = ResultDocument.build(input({ outputs: { a: '\u00e9'.repeat(5000), b: '\u{1F600}'.repeat(10) } }));
		const total = Object.values(result.outputs ?? {}).reduce((sum, value) => sum + Buffer.byteLength(value), 0);
		expect(total).toBeLessThanOrEqual(8192);
		expect(result.outputs?.a).toHaveLength(4096);
		expect(result.comment).toMatch(/truncated/);
	});

	it('keeps the truncation note inside the comment limit', () => {
		const result = ResultDocument.build(input({ comment: 'c'.repeat(2000), outputs: { a: 'x'.repeat(9000) } }));
		expect(result.comment).toHaveLength(2000);
	});
});
