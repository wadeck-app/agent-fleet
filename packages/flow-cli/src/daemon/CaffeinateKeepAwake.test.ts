import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

import { CaffeinateKeepAwake } from './CaffeinateKeepAwake.js';
import type { SleepInhibitorChild } from './SleepInhibitor.js';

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
	const keepAwake = new CaffeinateKeepAwake({ spawn, daemonPid: 4242, log });
	const errors = (): string[] => log.mock.calls.filter(([level]) => level === 'error').map(([, message]) => message);
	return { keepAwake, spawn, log, children, errors };
}

describe('CaffeinateKeepAwake', () => {
	it('spawns caffeinate once, as an argument array tied to the daemon pid, at the 0 to 1 transition', () => {
		const { keepAwake, spawn, log } = build();

		keepAwake.setActiveCount(1);

		expect(spawn).toHaveBeenCalledExactlyOnceWith('/usr/bin/caffeinate', ['-s', '-w', '4242'], { windowsHide: true });
		expect(log).toHaveBeenCalledWith('info', expect.stringContaining('acquired'));
	});

	it('warns once, naming the battery limit, however many times it acquires', () => {
		const { keepAwake, errors } = build();

		keepAwake.setActiveCount(1);
		keepAwake.setActiveCount(0);
		keepAwake.setActiveCount(1);

		expect(errors()).toHaveLength(1);
		expect(errors()[0]).toMatch(/AC power.*battery.*sleep/s);
	});

	it('does not spawn again from 1 to 2, nor kill from 2 to 1', () => {
		const { keepAwake, spawn, children } = build();

		keepAwake.setActiveCount(1);
		keepAwake.setActiveCount(2);
		keepAwake.setActiveCount(1);

		expect(spawn).toHaveBeenCalledTimes(1);
		expect(children[0].kill).not.toHaveBeenCalled();
	});

	it('kills the child and logs a release when the count returns to 0', () => {
		const { keepAwake, children, log } = build();

		keepAwake.setActiveCount(1);
		keepAwake.setActiveCount(0);

		expect(children[0].kill).toHaveBeenCalledTimes(1);
		expect(log).toHaveBeenCalledWith('info', expect.stringContaining('released'));
	});

	it('holds nothing while the count stays 0', () => {
		const { keepAwake, spawn } = build();

		keepAwake.setActiveCount(0);

		expect(spawn).not.toHaveBeenCalled();
	});

	it('spawns again for the next 0 to 1 transition', () => {
		const { keepAwake, spawn } = build();

		keepAwake.setActiveCount(1);
		keepAwake.setActiveCount(0);
		keepAwake.setActiveCount(1);

		expect(spawn).toHaveBeenCalledTimes(2);
	});

	it('logs one error naming the cause and the opt-out when the child cannot start, and does not throw', () => {
		const { keepAwake, children, errors } = build();

		keepAwake.setActiveCount(1);
		children[0].emit('error', new Error('spawn /usr/bin/caffeinate ENOENT'));
		children[0].emit('exit', null, null);

		// The battery warning is the other error line.
		const failures = errors().filter(message => message.includes('failed'));
		expect(failures).toHaveLength(1);
		expect(failures[0]).toMatch(/ENOENT.*Mac may sleep.*FLOW_DAEMON_INHIBIT_SLEEP=0/);
	});

	it('logs the error when spawn throws synchronously', () => {
		const { keepAwake, errors } = build({ spawnThrows: new Error('boom') });

		expect(() => keepAwake.setActiveCount(1)).not.toThrow();

		expect(errors().some(message => message.includes('boom'))).toBe(true);
	});

	it('logs an error when the child exits unexpectedly, and does not respawn before the next 0 to 1', () => {
		const { keepAwake, spawn, children, errors } = build();

		keepAwake.setActiveCount(1);
		children[0].emit('exit', 1, null);
		keepAwake.setActiveCount(2);

		expect(errors().some(message => /exited unexpectedly \(code 1/.test(message))).toBe(true);
		expect(spawn).toHaveBeenCalledTimes(1);
	});

	it('does not log the exit that follows its own kill', () => {
		const { keepAwake, children, errors } = build();

		keepAwake.setActiveCount(1);
		keepAwake.setActiveCount(0);
		children[0].emit('exit', null, 'SIGTERM');

		expect(errors().filter(message => message.includes('failed'))).toEqual([]);
	});

	it('kills the child on dispose and ignores later counts', () => {
		const { keepAwake, spawn, children } = build();

		keepAwake.setActiveCount(1);
		keepAwake.dispose();
		keepAwake.setActiveCount(1);

		expect(children[0].kill).toHaveBeenCalledTimes(1);
		expect(spawn).toHaveBeenCalledTimes(1);
	});
});
