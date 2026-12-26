import { describe, expect, it, vi } from 'vitest';

import type { WorkerApplyRequest, WorkerApplyResult } from '../requests/WorkerRegistrationApplier.js';
import { DistributeApplier } from './DistributeApplier.js';

const ENV = { MACHINE_LOG_PROPOSAL_ID: 'p1', MACHINE_LOG_AT: '1766656800', MACHINE_LOG_PROPOSER: 'mac' };

function make(result: WorkerApplyResult = { exitCode: 0, message: 'ok' }, env: NodeJS.ProcessEnv = ENV) {
	const apply = vi.fn<(request: WorkerApplyRequest) => Promise<WorkerApplyResult>>().mockResolvedValue(result);
	const readStdin = vi.fn(() => '{"version":"1","flows":[]}');
	return { apply, readStdin, applier: new DistributeApplier({ env, readStdin, apply }) };
}

const REGISTER = ['register', '--machine', 'mac', '--schema', '1', '--stdin'];

describe('DistributeApplier', () => {
	it('maps the log context onto the plain flags of the generic apply', async () => {
		const { applier, apply } = make();
		expect(await applier.run(REGISTER)).toEqual({ exitCode: 0, message: 'ok' });
		expect(apply).toHaveBeenCalledWith({ operation: 'register', machine: 'mac', at: '2025-12-25T10:00:00.000Z', schema: '1', entry: 'p1', body: '{"version":"1","flows":[]}' });
	});

	it('reads stdin only with --stdin', async () => {
		const { applier, apply, readStdin } = make();
		await applier.run(['unregister', '--machine', 'mac', '--schema', '1']);
		expect(readStdin).not.toHaveBeenCalled();
		expect(apply.mock.calls[0]?.[0].body).toBeUndefined();
	});

	it.each([
		[0, 0],
		[1, 1],
		[3, 10],
		[4, 75],
	])('generic exit %i becomes %i', async (generic, expected) => {
		const { applier } = make({ exitCode: generic as 0 | 1 | 3 | 4, message: 'm' });
		expect((await applier.run(REGISTER)).exitCode).toBe(expected);
	});

	it('refuses (10) a machine that is not the proposer', async () => {
		const { applier, apply } = make(undefined, { ...ENV, MACHINE_LOG_PROPOSER: 'other' });
		const outcome = await applier.run(REGISTER);
		expect(outcome.exitCode).toBe(10);
		expect(outcome.message).toMatch(/registers only itself.*Fix:/);
		expect(apply).not.toHaveBeenCalled();
	});

	it('refuses (10) when the proposer is unknown', async () => {
		const { applier } = make(undefined, { MACHINE_LOG_PROPOSAL_ID: 'p1', MACHINE_LOG_AT: '1766656800' });
		expect((await applier.run(REGISTER)).exitCode).toBe(10);
	});

	it('an unknown schema is 75 before any other check, even with unknown flags', async () => {
		const { applier, apply } = make();
		expect((await applier.run(['register', '--machine', 'mac', '--schema', '2', '--new-flag', 'x'])).exitCode).toBe(75);
		expect(apply).not.toHaveBeenCalled();
	});

	it.each([
		['an unknown operation', ['drop', '--machine', 'mac', '--schema', '1']],
		['an unexpected flag', ['register', '--machine', 'mac', '--schema', '1', '--extra']],
		['a flag twice', ['register', '--machine', 'mac', '--machine', 'mac', '--schema', '1']],
		['--stdin twice', [...REGISTER, '--stdin']],
		['a flag without value', ['register', '--machine']],
		['no machine', ['register', '--schema', '1']],
		['no operation', []],
	])('refuses (10) %s', async (_name, words) => {
		const { applier } = make();
		expect((await applier.run(words)).exitCode).toBe(10);
	});

	it('refuses (10) a missing log context', async () => {
		const { applier } = make(undefined, {});
		expect((await applier.run(REGISTER)).exitCode).toBe(10);
	});

	it('an unexpected error is a failure (1) with its message', async () => {
		const { applier, apply } = make();
		apply.mockRejectedValue(new Error('boom'));
		expect(await applier.run(REGISTER)).toEqual({ exitCode: 1, message: 'boom' });
	});
});
