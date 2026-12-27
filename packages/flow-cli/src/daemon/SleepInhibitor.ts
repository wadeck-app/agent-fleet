import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import type { KeepAwake } from './KeepAwake.js';

/** What the inhibitor needs from the child it starts. A `ChildProcess` satisfies it. */
export interface SleepInhibitorChild {
	on(event: 'error', listener: (error: Error) => void): unknown;
	on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
	kill(): unknown;
}

/** `child_process.spawn` reduced to what is used: a command and its arguments, no shell. */
export type SleepInhibitorSpawn = (command: string, args: string[], options: { windowsHide: true }) => SleepInhibitorChild;

export interface SleepInhibitorOptions {
	spawn: SleepInhibitorSpawn;
	/** The child ends by itself when this process dies (`tail --pid`). */
	daemonPid: number;
	log: (level: 'info' | 'error', message: string) => void;
}

/** The variable that turns the keep-awake off with "0" (on by default); named in the messages so the fix is actionable. */
export const INHIBIT_SLEEP_ENV = 'FLOW_DAEMON_INHIBIT_SLEEP';

/**
 * Holds a logind sleep inhibitor (`systemd-inhibit`) while at least one execution is running, so a box with an idle
 * suspend timer does not suspend in the middle of a run.
 *
 * A failure (no systemd-inhibit, child exited) is logged, never thrown, and is not retried until the count goes back to
 * 0 and rises again: no respawn loop.
 */
export class SleepInhibitor implements KeepAwake {
	private child: SleepInhibitorChild | undefined;
	private previousCount = 0;
	private disposed = false;

	constructor(private readonly options: SleepInhibitorOptions) {}

	/** @param count executions that are running and not paused. */
	setActiveCount(count: number): void {
		if (this.disposed) {
			return;
		}
		const previous = this.previousCount;
		this.previousCount = count;
		if (count > 0 && previous === 0) {
			this.acquire(count);
		} else if (count === 0) {
			this.release();
		}
	}

	/** Releases the inhibitor; later counts are ignored. */
	dispose(): void {
		this.disposed = true;
		this.release();
	}

	private acquire(count: number): void {
		let child: SleepInhibitorChild;
		try {
			const inhibitArguments = [
				'--what=sleep',
				'--who=flow',
				`--why=flow: ${String(count)} active execution(s)`,
				'--mode=block',
				'tail',
				`--pid=${String(this.options.daemonPid)}`,
				'-f',
				'/dev/null',
			];
			child = this.options.spawn('systemd-inhibit', inhibitArguments, { windowsHide: true });
		} catch (error) {
			this.logFailure(getBareErrorMessage(error));
			return;
		}
		this.child = child;
		child.on('error', error => {
			// An error of a child already released (or replaced) says nothing about the current hold.
			if (this.child === child) {
				this.child = undefined;
				this.logFailure(getBareErrorMessage(error));
			}
		});
		child.on('exit', (code, signal) => {
			if (this.child === child) {
				this.child = undefined;
				this.logFailure(
					`the inhibitor process exited unexpectedly (code ${String(code)}, signal ${String(signal)})`
				);
			}
		});
		this.options.log('info', `Sleep inhibitor acquired: ${String(count)} active execution(s)`);
	}

	private release(): void {
		const child = this.child;
		if (child === undefined) {
			return;
		}
		// Cleared first: the exit this kill causes is expected, not a failure.
		this.child = undefined;
		child.kill();
		this.options.log('info', 'Sleep inhibitor released');
	}

	private logFailure(cause: string): void {
		this.options.log(
			'error',
			`Sleep inhibitor failed: ${cause}. The machine may suspend during a run. Fix: install systemd (systemd-inhibit must be in the PATH of the daemon), or set ${INHIBIT_SLEEP_ENV}=0. Not retried before the next idle-to-running transition.`
		);
	}
}
