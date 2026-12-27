import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

import { SleepInhibitor, type SleepInhibitorChild } from './SleepInhibitor.js';

class FakeChild extends EventEmitter implements SleepInhibitorChild {
	readonly kill = vi.fn();
}

function build(options: { spawnThrows?: Error } = {}) {
	const children: FakeChild[] = [];
	const spawn = vi.fn((_command: string, _args: string[], _options: { windowsHide: true }) => {
		if (options.spawnThrows !== undefined) {
			throw options.spawnThrows;
		}
		const child = new FakeChild();
		children.push(child);
		return child;
	});
	const log = vi.fn<(level: 'info' | 'error', message: string) => void>();
	const inhibitor = new SleepInhibitor({ spawn, daemonPid: 4242, log });
	const errors = (): string[] => log.mock.calls.filter(([level]) => level === 'error').map(([, message]) => message);
	return { inhibitor, spawn, log, children, errors };
}

describe('SleepInhibitor', () => {
	it('spawns systemd-inhibit once, as an argument array tied to the daemon pid, at the 0 to 1 transition', () => {
		const { inhibitor, spawn, log } = build();

		inhibitor.setActiveCount(1);

		expect(spawn).toHaveBeenCalledExactlyOnceWith('systemd-inhibit', [
			'--what=sleep',
			'--who=flow',
			'--why=flow: 1 active execution(s)',
			'--mode=block',
			'tail',
			'--pid=4242',
			'-f',
			'/dev/null',
		], { windowsHide: true });
		expect(log).toHaveBeenCalledWith('info', expect.stringContaining('acquired'));
	});

	it('does not spawn again from 1 to 2, nor kill from 2 to 1', () => {
		const { inhibitor, spawn, children } = build();

		inhibitor.setActiveCount(1);
		inhibitor.setActiveCount(2);
		inhibitor.setActiveCount(1);

		expect(spawn).toHaveBeenCalledTimes(1);
		expect(children[0].kill).not.toHaveBeenCalled();
	});

	it('kills the child and logs a release when the count returns to 0', () => {
		const { inhibitor, children, log } = build();

		inhibitor.setActiveCount(1);
		inhibitor.setActiveCount(0);

		expect(children[0].kill).toHaveBeenCalledTimes(1);
		expect(log).toHaveBeenCalledWith('info', expect.stringContaining('released'));
	});

	it('holds nothing while the count stays 0 (only paused executions)', () => {
		const { inhibitor, spawn } = build();

		inhibitor.setActiveCount(0);
		inhibitor.setActiveCount(0);

		expect(spawn).not.toHaveBeenCalled();
	});

	it('spawns again for the next 0 to 1 transition', () => {
		const { inhibitor, spawn } = build();

		inhibitor.setActiveCount(1);
		inhibitor.setActiveCount(0);
		inhibitor.setActiveCount(1);

		expect(spawn).toHaveBeenCalledTimes(2);
	});

	it('logs one error naming the cause and the fix when the command is missing, and does not throw', () => {
		const { inhibitor, children, errors } = build();

		inhibitor.setActiveCount(1);
		children[0].emit('error', new Error('spawn systemd-inhibit ENOENT'));
		// A child that fails to start may also report an exit.
		children[0].emit('exit', null, null);

		expect(errors()).toHaveLength(1);
		expect(errors()[0]).toMatch(/ENOENT.*install systemd.*set FLOW_DAEMON_INHIBIT_SLEEP=0/);
	});

	it('logs the error when spawn throws synchronously', () => {
		const { inhibitor, errors } = build({ spawnThrows: new Error('boom') });

		expect(() => inhibitor.setActiveCount(1)).not.toThrow();

		expect(errors()).toHaveLength(1);
		expect(errors()[0]).toContain('boom');
	});

	it('logs an error when the child exits unexpectedly', () => {
		const { inhibitor, children, errors } = build();

		inhibitor.setActiveCount(1);
		children[0].emit('exit', 1, null);

		expect(errors()).toHaveLength(1);
		expect(errors()[0]).toMatch(/exited unexpectedly \(code 1/);
	});

	it('does not log the exit that follows its own kill', () => {
		const { inhibitor, children, errors } = build();

		inhibitor.setActiveCount(1);
		inhibitor.setActiveCount(0);
		children[0].emit('exit', null, 'SIGTERM');

		expect(errors()).toEqual([]);
	});

	it('does not respawn after a failure while the count stays above 0, only at the next 0 to 1', () => {
		const { inhibitor, spawn, children } = build();

		inhibitor.setActiveCount(1);
		children[0].emit('exit', 1, null);
		inhibitor.setActiveCount(2);
		inhibitor.setActiveCount(1);
		expect(spawn).toHaveBeenCalledTimes(1);

		inhibitor.setActiveCount(0);
		inhibitor.setActiveCount(1);
		expect(spawn).toHaveBeenCalledTimes(2);
	});

	it('kills the child on dispose and ignores later counts', () => {
		const { inhibitor, spawn, children } = build();

		inhibitor.setActiveCount(1);
		inhibitor.dispose();
		inhibitor.setActiveCount(0);
		inhibitor.setActiveCount(1);

		expect(children[0].kill).toHaveBeenCalledTimes(1);
		expect(spawn).toHaveBeenCalledTimes(1);
	});
});
