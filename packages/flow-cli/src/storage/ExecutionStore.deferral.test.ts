import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { ExecutionStore } from './ExecutionStore';
import type { StepDeferral, StepDeferralContext } from './ExecutionTransition';

const EXEC_ID = 'defe0001';
const SINCE_MS = Date.parse('2026-10-04T14:00:00.000Z');

const deferral: StepDeferral = {
	reason: 'sso-expired',
	message: 'The SSO session expired',
	phase: 'worker',
	retryAfterSeconds: 30,
	workerSource: 'sandbox',
};
const context: StepDeferralContext = { workerId: '1cf737c3', sinceMs: SINCE_MS, maxWaitSeconds: 900 };

describe('ExecutionStore step deferral record', () => {
	let dir: string;
	let store: ExecutionStore;

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exec-store-deferral-'));
		store = new ExecutionStore(dir);
		store.create({ executionId: EXEC_ID, flowFile: 'f.yml', flowId: 'f', stepIds: ['a', 'b'] });
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('stores the deferral on the pending step, without touching the status of the step or of the run', () => {
		store.notifyStepDeferred(EXEC_ID, 'a', deferral, context);

		const state = store.read(EXEC_ID);
		expect(state.status).toBe('queued');
		expect(state.currentSteps).toEqual([]);
		expect(state.steps['a']).toEqual({
			status: 'pending',
			deferral: {
				reason: 'sso-expired',
				message: 'The SSO session expired',
				phase: 'worker',
				workerId: '1cf737c3',
				workerSource: 'sandbox',
				since: '2026-10-04T14:00:00.000Z',
				retryAfterSeconds: 30,
				maxWaitSeconds: 900,
			},
		});
	});

	it('leaves no `deferral` key on a step that was never deferred', () => {
		store.notifyStepDeferred(EXEC_ID, 'a', deferral, context);

		expect(Object.keys(store.read(EXEC_ID).steps['b']!)).toEqual(['status']);
		expect(fs.readFileSync(path.join(dir, `${EXEC_ID}.json`), 'utf8')).not.toMatch(/"b":\{[^}]*deferral/);
	});

	it('omits workerSource when the worker has none', () => {
		store.notifyStepDeferred(EXEC_ID, 'a', { ...deferral, workerSource: undefined }, context);

		expect(store.read(EXEC_ID).steps['a']!.deferral).not.toHaveProperty('workerSource');
	});

	it('replaces the deferral with a newer one (new reason and retry), keeping the moment the wait began', () => {
		store.notifyStepDeferred(EXEC_ID, 'a', deferral, context);
		store.notifyStepDeferred(
			EXEC_ID,
			'a',
			{ reason: 'disk-full', message: 'no space', phase: 'worker', retryAfterSeconds: 60 },
			{ workerId: '1cf737c3', sinceMs: SINCE_MS, maxWaitSeconds: 900 }
		);

		expect(store.read(EXEC_ID).steps['a']!.deferral).toEqual({
			reason: 'disk-full',
			message: 'no space',
			phase: 'worker',
			workerId: '1cf737c3',
			since: '2026-10-04T14:00:00.000Z',
			retryAfterSeconds: 60,
			maxWaitSeconds: 900,
		});
	});

	it('fails loudly, naming the step, when it is not part of the execution', () => {
		expect(() => store.notifyStepDeferred(EXEC_ID, 'ghost', deferral, context)).toThrow(
			/ghost.*not part of execution/
		);
	});

	it('still publishes the transition once', () => {
		const onTransition = vi.fn();
		const listening = new ExecutionStore(dir, 30, undefined, { onTransition });

		listening.notifyStepDeferred(EXEC_ID, 'a', deferral, context);

		expect(onTransition).toHaveBeenCalledTimes(1);
		expect(onTransition.mock.calls[0]![0]).toMatchObject({ kind: 'step-deferred', stepId: 'a', deferral });
	});

	describe('is cleared', () => {
		beforeEach(() => {
			store.notifyStepDeferred(EXEC_ID, 'a', deferral, context);
			store.notifyStepDeferred(EXEC_ID, 'b', deferral, context);
		});

		it('when the step starts', () => {
			store.markStepRunning(EXEC_ID, 'a');

			const state = store.read(EXEC_ID);
			expect(state.steps['a']).not.toHaveProperty('deferral');
			expect(state.steps['a']!.status).toBe('running');
			expect(state.steps['b']!.deferral).toBeDefined();
		});

		it('when the step completes, fails or is skipped', () => {
			store.markStepRunning(EXEC_ID, 'a');
			store.markStepCompleted(EXEC_ID, 'a');
			store.markStepSkipped(EXEC_ID, 'b', 'not needed');

			const state = store.read(EXEC_ID);
			expect(state.steps['a']).not.toHaveProperty('deferral');
			expect(state.steps['b']).not.toHaveProperty('deferral');
		});

		it('when the step fails without ever starting (the bounded wait ended)', () => {
			store.markStepFailed(EXEC_ID, 'a', 'worker not ready for 900s');

			expect(store.read(EXEC_ID).steps['a']).not.toHaveProperty('deferral');
		});

		it('on every step when the run ends', () => {
			store.markExecutionFailed(EXEC_ID);

			const state = store.read(EXEC_ID);
			expect(state.steps['a']).not.toHaveProperty('deferral');
			expect(state.steps['b']).not.toHaveProperty('deferral');
		});

		it('when the step is reset to pending for a re-run', () => {
			store.markStepsPending(EXEC_ID, ['a']);

			expect(store.read(EXEC_ID).steps['a']).not.toHaveProperty('deferral');
		});
	});
});
