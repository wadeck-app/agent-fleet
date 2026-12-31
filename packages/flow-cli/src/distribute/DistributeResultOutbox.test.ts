import { describe, expect, it, vi } from 'vitest';

import { CarrierCli } from './CarrierCli.js';
import { DistributeResultOutbox } from './DistributeResultOutbox.js';
import type { RequestLog } from '../requests/RequestWorkerLoop.js';
import type { FlowResult } from '../requests/ResultDocument.js';
import { FakeProcessRunner } from '../requests/testing/FakeProcessRunner.js';

const RESULT: FlowResult = { v: 1, kind: 'flow-result', requestId: 'k1', status: 'completed', comment: 'ok', executionId: 'e1', by: 'mac-m2', finishedAt: '2026-12-25T11:03:00Z' };

function build() {
	const runner = new FakeProcessRunner();
	const log = vi.fn<RequestLog>();
	return { runner, log, outbox: new DistributeResultOutbox(new CarrierCli(runner), log) };
}

describe('DistributeResultOutbox', () => {
	it('sends the result JSON on stdin to the peer, keyed by the requestId', async () => {
		const { runner, outbox } = build();
		runner.answer(0, '{"status":"acked"}');
		await outbox.send({ peer: 'mac-a', result: RESULT });
		expect(runner.runs).toEqual([
			{ program: 'machine', args: ['send', 'mac-a', 'flow-result', '--stdin', '--key', 'k1', '--json'], stdin: JSON.stringify(RESULT) },
		]);
	});

	it('exit 1 (not acknowledged yet) counts as sent: no throw, the reason and stdout are logged', async () => {
		const { runner, outbox, log } = build();
		runner.answer(1, '{"status":"queued","reason":"peer offline","fix":"wait"}', 'peer offline. Fix: wait');
		await outbox.send({ peer: 'mac-a', result: RESULT });
		expect(log).toHaveBeenCalledWith(
			'info',
			expect.stringMatching(/k1.*mac-a.*waits in the machine outbox.*never sent again.*peer offline.*queued/s),
		);
	});

	it.each([2, 3, 4, null])('exit %s throws loudly with the stderr', async exitCode => {
		const { runner, outbox } = build();
		runner.answer(exitCode, '', 'Unknown machine "mac-a". Fix: machine peers');
		await expect(outbox.send({ peer: 'mac-a', result: RESULT })).rejects.toThrow(/"machine send mac-a flow-result.*Unknown machine "mac-a"\. Fix: machine peers/);
	});

	it('propagates a program that cannot be started', async () => {
		const { runner, outbox } = build();
		runner.reject(new Error('spawn failed'));
		await expect(outbox.send({ peer: 'mac-a', result: RESULT })).rejects.toThrow(/Cannot run "machine send.*spawn failed/);
	});

	it.each([
		['peer', '--evil', 'k1'],
		['requestId', 'mac-a', '-k'],
	])('refuses a %s that machine would read as an option', async (_name, peer, requestId) => {
		const { runner, outbox } = build();
		await expect(outbox.send({ peer, result: { ...RESULT, requestId } })).rejects.toThrow(/option.*Fix:/s);
		expect(runner.runs).toHaveLength(0);
	});
});
