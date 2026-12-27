import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import type { KeepAwake } from './KeepAwake.js';
import { INHIBIT_SLEEP_ENV, type SleepInhibitorChild, type SleepInhibitorSpawn } from './SleepInhibitor.js';

export interface CaffeinateKeepAwakeOptions {
	spawn: SleepInhibitorSpawn;
	/** `caffeinate -w` ends the child when this process dies. */
	daemonPid: number;
	log: (level: 'info' | 'error', message: string) => void;
}

/** Absolute path: a daemon started by launchd or a restricted PATH still finds it. */
const CAFFEINATE = '/usr/bin/caffeinate';

/**
 * Holds `caffeinate -s -w <daemon pid>` while the count is above 0, so a Mac does not go to idle sleep in the middle of a
 * run. `-s` prevents system sleep on AC power only: on battery the Mac may still sleep, said once in the log.
 *
 * A failure is logged, never thrown, and is not retried until the count goes back to 0 and rises again.
 */
export class CaffeinateKeepAwake implements KeepAwake {
	private child: SleepInhibitorChild | undefined;
	private previousCount = 0;
	private disposed = false;
	private batteryWarned = false;

	constructor(private readonly options: CaffeinateKeepAwakeOptions) {}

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

	dispose(): void {
		this.disposed = true;
		this.release();
	}

	private acquire(count: number): void {
		let child: SleepInhibitorChild;
		try {
			child = this.options.spawn(CAFFEINATE, ['-s', '-w', String(this.options.daemonPid)], { windowsHide: true });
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
					`the caffeinate process exited unexpectedly (code ${String(code)}, signal ${String(signal)})`
				);
			}
		});
		this.options.log('info', `Keep-awake acquired (caffeinate): ${String(count)} active execution(s)`);
		if (!this.batteryWarned) {
			this.batteryWarned = true;
			this.options.log(
				'error',
				`Keep-awake only works on AC power (caffeinate -s): on battery the Mac may still sleep during a run. Set ${INHIBIT_SLEEP_ENV}=0 to turn the keep-awake off.`
			);
		}
	}

	private release(): void {
		const child = this.child;
		if (child === undefined) {
			return;
		}
		// Cleared first: the exit this kill causes is expected, not a failure.
		this.child = undefined;
		child.kill();
		this.options.log('info', 'Keep-awake released (caffeinate)');
	}

	private logFailure(cause: string): void {
		this.options.log(
			'error',
			`Keep-awake failed: ${cause}. The Mac may sleep during a run. Fix: ${CAFFEINATE} must exist and be executable by the daemon, or set ${INHIBIT_SLEEP_ENV}=0. Not retried before the next idle-to-running transition.`
		);
	}
}
