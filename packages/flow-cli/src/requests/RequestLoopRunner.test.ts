import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestLoopRunner } from './RequestLoopRunner.js';
import type { RequestLog } from './RequestWorkerLoop.js';

function deferred(): { promise: Promise<void>; resolve: () => void } {
	let resolve!: () => void;
	const promise = new Promise<void>(r => {
		resolve = r;
	});
	return { promise, resolve };
}

const FIXES = { cycle: 'check the cycle', publication: 'check the publication' };

describe('RequestLoopRunner', () => {
	const journal: string[] = [];
	const log = vi.fn<RequestLog>();
	let recover: ReturnType<typeof vi.fn<() => Promise<void>>>;
	let processOnce: ReturnType<typeof vi.fn<() => Promise<void>>>;

	const makeRunner = (): RequestLoopRunner => new RequestLoopRunner({ loop: { recover, process: processOnce }, pollMs: 1000, log, fixes: FIXES });

	beforeEach(() => {
		vi.useFakeTimers();
		journal.length = 0;
		log.mockReset();
		recover = vi.fn(() => {
			journal.push('recover');
			return Promise.resolve();
		});
		processOnce = vi.fn(() => {
			journal.push('process');
			return Promise.resolve();
		});
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('recovers once, then processes at start and every poll', async () => {
		const runner = makeRunner();
		runner.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(journal).toEqual(['recover', 'process']);

		await vi.advanceTimersByTimeAsync(2000);
		expect(journal).toEqual(['recover', 'process', 'process', 'process']);
		await runner.stop();
	});

	it('never overlaps: the next poll is counted from the end of the previous cycle', async () => {
		const gate = deferred();
		processOnce.mockImplementationOnce(() => gate.promise);
		const runner = makeRunner();
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);
		expect(processOnce).toHaveBeenCalledTimes(1);

		gate.resolve();
		await vi.advanceTimersByTimeAsync(0);
		expect(processOnce).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1000);
		expect(processOnce).toHaveBeenCalledTimes(2);
		await runner.stop();
	});

	it('logs a failing recover with cause and fix, and still processes', async () => {
		recover.mockRejectedValueOnce(new Error('store unreadable'));
		const runner = makeRunner();
		runner.start();
		await vi.advanceTimersByTimeAsync(0);

		expect(log).toHaveBeenCalledWith('error', expect.stringMatching(/store unreadable.*Fix:/));
		expect(processOnce).toHaveBeenCalledTimes(1);
		await runner.stop();
	});

	it('logs a failing cycle and keeps polling', async () => {
		processOnce.mockRejectedValueOnce(new Error('machine not installed'));
		const runner = makeRunner();
		runner.start();
		await vi.advanceTimersByTimeAsync(1000);

		expect(log).toHaveBeenCalledTimes(1);
		expect(log).toHaveBeenCalledWith('error', expect.stringMatching(/machine not installed.*Fix:/));
		expect(processOnce).toHaveBeenCalledTimes(2);
		await runner.stop();
	});

	it('stop() ends the polling and waits for the cycle in progress', async () => {
		const gate = deferred();
		processOnce.mockImplementationOnce(() => gate.promise);
		const runner = makeRunner();
		runner.start();
		await vi.advanceTimersByTimeAsync(0);

		let stopped = false;
		const stopping = runner.stop().then(() => {
			stopped = true;
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(stopped).toBe(false);

		gate.resolve();
		await stopping;
		await vi.advanceTimersByTimeAsync(10_000);
		expect(processOnce).toHaveBeenCalledTimes(1);
	});

	it('stop() before the first cycle ends starts nothing more', async () => {
		const runner = makeRunner();
		runner.start();
		await runner.stop();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(processOnce).toHaveBeenCalledTimes(0);
	});

	it('publishes the availability after each process, in the same cycle', async () => {
		const publish = vi.fn(() => {
			journal.push('publish');
			return Promise.resolve();
		});
		const runner = new RequestLoopRunner({ loop: { recover, process: processOnce }, availability: { publish, withdraw: () => Promise.resolve() }, pollMs: 1000, log, fixes: FIXES });
		runner.start();
		await vi.advanceTimersByTimeAsync(1000);

		expect(journal).toEqual(['recover', 'process', 'publish', 'process', 'publish']);
		await runner.stop();
	});

	it('logs a failing publication with a fix about the machine daemon and keeps cycling', async () => {
		const publish = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('unknown peer'));
		publish.mockResolvedValue();
		const runner = new RequestLoopRunner({ loop: { recover, process: processOnce }, availability: { publish, withdraw: () => Promise.resolve() }, pollMs: 1000, log, fixes: FIXES });
		runner.start();
		await vi.advanceTimersByTimeAsync(1000);

		expect(log).toHaveBeenCalledTimes(1);
		expect(log).toHaveBeenCalledWith('error', expect.stringMatching(/Availability publication failed: unknown peer.*Fix: check the publication/));
		expect(publish).toHaveBeenCalledTimes(2);
		await runner.stop();
	});

	it('withdraws the machine once at stop(), after the last cycle', async () => {
		const withdraw = vi.fn(() => {
			journal.push('withdraw');
			return Promise.resolve();
		});
		const runner = new RequestLoopRunner({ loop: { recover, process: processOnce }, availability: { publish: () => Promise.resolve(), withdraw }, pollMs: 1000, log, fixes: FIXES });
		runner.start();
		await vi.advanceTimersByTimeAsync(0);
		await runner.stop();
		await runner.stop();

		expect(withdraw).toHaveBeenCalledTimes(1);
		expect(journal).toEqual(['recover', 'process', 'withdraw']);
	});

	it('does not withdraw a machine that never started', async () => {
		const withdraw = vi.fn(() => Promise.resolve());
		const runner = new RequestLoopRunner({ loop: { recover, process: processOnce }, availability: { publish: () => Promise.resolve(), withdraw }, pollMs: 1000, log, fixes: FIXES });
		await runner.stop();

		expect(withdraw).not.toHaveBeenCalled();
	});

	it('refuses to start twice', () => {
		const runner = makeRunner();
		runner.start();
		expect(() => runner.start()).toThrow('already started');
	});

	it('refuses a non-positive poll period', () => {
		expect(() => new RequestLoopRunner({ loop: { recover, process: processOnce }, pollMs: 0, log, fixes: FIXES })).toThrow('pollMs');
	});

	it('stop() without start is a no-op', async () => {
		await expect(makeRunner().stop()).resolves.toBeUndefined();
	});
});
