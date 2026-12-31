import { describe, expect, it } from 'vitest';

import { ProgramNotFoundError } from '#cli/commands/NodeProcessRunner.js';
import { CarrierCli } from './CarrierCli.js';
import { FakeProcessRunner } from '../requests/testing/FakeProcessRunner.js';

describe('CarrierCli', () => {
	it('runs the machine program with the arguments and the stdin, and returns the result as is', async () => {
		const runner = new FakeProcessRunner().answer(1, 'out', 'err');
		const result = await new CarrierCli(runner).run(['inbox', 'ack', 'm1'], 'text');
		expect(runner.runs).toEqual([{ program: 'machine', args: ['inbox', 'ack', 'm1'], stdin: 'text' }]);
		expect(result).toEqual({ exitCode: 1, stdout: 'out', stderr: 'err' });
	});

	it('names the command and the install fix when the program cannot be started', async () => {
		const cli = new CarrierCli(new FakeProcessRunner().reject(new ProgramNotFoundError('machine')));
		await expect(cli.run(['inbox', '--json'])).rejects.toThrow(/"machine inbox --json".*not found.*Fix: install/s);
	});

	it('failure() names the command, exit code and stderr, and keeps the Fix of stderr', () => {
		const cli = new CarrierCli(new FakeProcessRunner());
		const error = cli.failure(['send', 'mac'], { exitCode: 3, stdout: '', stderr: 'Unknown machine "mac". Fix: machine peers' });
		expect(error.message).toBe('"machine send mac" exited with code 3: Unknown machine "mac". Fix: machine peers');
	});

	it('failure() adds a generic Fix when stderr has none, and says so when stderr is empty or the exit is a signal', () => {
		const cli = new CarrierCli(new FakeProcessRunner());
		expect(cli.failure(['x'], { exitCode: 1, stdout: '', stderr: 'boom' }).message).toMatch(/exited with code 1: boom Fix: run the command by hand/);
		expect(cli.failure(['x'], { exitCode: null, stdout: '', stderr: '' }).message).toMatch(/killed by a signal: \(no stderr\) Fix:/);
	});
});
