import { INHIBIT_SLEEP_ENV } from './SleepInhibitor.js';

/** Which keep-awake the daemon builds: `systemd-inhibit` (Linux), `caffeinate` (macOS), or none. */
export type KeepAwakeMode = 'systemd-inhibit' | 'caffeinate' | 'off';

export interface SleepInhibitResolution {
	mode: KeepAwakeMode;
	/** Startup error line to log; the keep-awake stays off when there is one. */
	problem?: string;
	/** Startup info line to log: the keep-awake is off because it was asked to be. */
	notice?: string;
}

/**
 * Which keep-awake to hold while a run is active. On by default on Linux and macOS; `FLOW_DAEMON_INHIBIT_SLEEP=0` turns
 * it off.
 *
 * Never throws: an invalid value or an unsupported platform leaves it off and returns the line to log, so the daemon
 * still starts.
 */
export function resolveSleepInhibit(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): SleepInhibitResolution {
	const raw = env[INHIBIT_SLEEP_ENV];
	if (raw === '0') {
		return {
			mode: 'off',
			notice: `${INHIBIT_SLEEP_ENV}=0: the keep-awake is off, the machine may sleep during a run. Unset it to turn it back on.`,
		};
	}
	if (raw !== undefined && raw !== '' && raw !== '1') {
		return {
			mode: 'off',
			problem: `${INHIBIT_SLEEP_ENV}="${raw}" is not valid: accepted values are "0" (keep-awake off) and "1" or unset (on, the default). The keep-awake stays off.`,
		};
	}
	switch (platform) {
		case 'linux':
			return { mode: 'systemd-inhibit' };
		case 'darwin':
			return { mode: 'caffeinate' };
		default:
			return {
				mode: 'off',
				problem: `The keep-awake only exists on Linux and macOS (this platform: ${platform}): the machine may sleep during a run. Set ${INHIBIT_SLEEP_ENV}=0 to silence this line.`,
			};
	}
}
