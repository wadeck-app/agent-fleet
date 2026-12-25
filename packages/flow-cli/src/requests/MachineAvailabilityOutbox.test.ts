import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MachineAvailabilityOutbox } from './MachineAvailabilityOutbox.js';
import { MachineCli } from './MachineCli.js';
import { FakeProcessRunner } from './testing/FakeProcessRunner.js';

const DOC = { machine: 'mac-m2', at: '2026-12-25T12:00:00Z' };

describe('MachineAvailabilityOutbox', () => {
	let runner: FakeProcessRunner;
	const log = vi.fn();
	const makeOutbox = (): MachineAvailabilityOutbox => new MachineAvailabilityOutbox(new MachineCli(runner), log);

	beforeEach(() => {
		runner = new FakeProcessRunner();
		log.mockReset();
	});

	it('sends the document on stdin to the coordinator, on its topic, with a key of its own', async () => {
		runner.answer(0);
		await makeOutbox().send('thinkcentre', 'worker-presence', DOC);

		expect(runner.runs).toEqual([
			{ program: 'machine', args: ['send', 'thinkcentre', 'worker-presence', '--stdin', '--key', 'worker-presence-mac-m2-2026-12-25T12:00:00Z', '--json'], stdin: JSON.stringify(DOC) },
		]);
	});

	it('counts exit 1 (not acknowledged yet) as sent and says so', async () => {
		runner.answer(1, 'queued', 'peer asleep');
		await makeOutbox().send('thinkcentre', 'worker-presence', DOC);

		expect(log).toHaveBeenCalledWith('info', expect.stringContaining('peer asleep'));
	});

	it('fails with the stderr and a fix for any other exit code', async () => {
		runner.answer(2, '', 'unknown peer');
		await expect(makeOutbox().send('thinkcentre', 'worker-presence', DOC)).rejects.toThrow(/unknown peer.*Fix:/);
	});

	it('fails when machine cannot be started', async () => {
		runner.reject(new Error('spawn machine ENOENT'));
		await expect(makeOutbox().send('thinkcentre', 'worker-presence', DOC)).rejects.toThrow('spawn machine ENOENT');
	});

	it('refuses a document without machine and date', async () => {
		await expect(makeOutbox().send('thinkcentre', 'worker-presence', {})).rejects.toThrow('Fix: build it with WorkerDocuments');
	});

	it('refuses a coordinator that would be read as an option', async () => {
		await expect(makeOutbox().send('--help', 'worker-presence', DOC)).rejects.toThrow('Fix: set requests.coordinator');
		expect(runner.runs).toEqual([]);
	});
});
