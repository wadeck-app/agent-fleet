import { describe, expect, it } from 'vitest';
import { ReplicatedApplierInvocation } from './ReplicatedApplierInvocation.js';

describe('ReplicatedApplierInvocation', () => {
	it.each([
		[['distribute', 'apply', 'register', '--machine', 'a'], true],
		[['worker', 'apply', 'unregister', '--machine', 'a'], true],
		[['distribute', 'check'], false],
		[['worker', 'list', '--machines'], false],
		[['cli', 'update'], false],
		[[], false],
	])('%j -> %s', (args, expected) => {
		expect(ReplicatedApplierInvocation.matches(args)).toBe(expected);
	});
});
