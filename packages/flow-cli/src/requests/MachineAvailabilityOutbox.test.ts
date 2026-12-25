import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MachineAvailabilityOutbox } from './MachineAvailabilityOutbox.js';
import { MachineCli } from './MachineCli.js';
import { FakeProcessRunner } from './testing/FakeProcessRunner.js';

describe('MachineAvailabilityOutbox', () => {
	let runner: FakeProcessRunner;
	const log = vi.fn();
	const makeOutbox = (): MachineAvailabilityOutbox => new MachineAvailabilityOutbox(new MachineCli(runner), log);

	beforeEach(() => {
		runner = new FakeProcessRunner();
		log.mockReset();
	});

	it('sends the document on stdin to the coordinator, on its topic, without a key', async () => {
		runner.answer(0);
		await makeOutbox().send('thinkcentre', 'worker-presence', { v: 1 });

		expect(runner.runs).toEqual([
			{ program: 'machine', args: ['send', 'thinkcentre', 'worker-presence', '--stdin', '--json'], stdin: '{"v":1}' },
		]);
	});

	it('counts exit 1 (not acknowledged yet) as sent and says so', async () => {
		runner.answer(1, 'queued', 'peer asleep');
		await makeOutbox().send('thinkcentre', 'worker-presence', {});

		expect(log).toHaveBeenCalledWith('info', expect.stringContaining('peer asleep'));
	});

	it('fails with the stderr and a fix for any other exit code', async () => {
		runner.answer(2, '', 'unknown peer');
		await expect(makeOutbox().send('thinkcentre', 'worker-presence', {})).rejects.toThrow(/unknown peer.*Fix:/);
	});

	it('fails when machine cannot be started', async () => {
		runner.reject(new Error('spawn machine ENOENT'));
		await expect(makeOutbox().send('thinkcentre', 'worker-presence', {})).rejects.toThrow('spawn machine ENOENT');
	});

	it('refuses a coordinator that would be read as an option', async () => {
		await expect(makeOutbox().send('--help', 'worker-presence', {})).rejects.toThrow('Fix: set requests.coordinator');
		expect(runner.runs).toEqual([]);
	});
});
