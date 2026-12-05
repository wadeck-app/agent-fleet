import { INHIBIT_SLEEP_ENV } from './SleepInhibitor.js';

export interface SleepInhibitResolution {
	enabled: boolean;
	/** Startup error lines to log; the feature stays off when there is one. */
	problem?: string;
}

/**
 * Whether the environment asks for the sleep inhibitor, and if so whether it can work here.
 *
 * Never throws: an invalid value or a non-Linux platform leaves the feature off and returns the line to log, so the
 * daemon still starts.
 */
export function resolveSleepInhibit(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): SleepInhibitResolution {
	const raw = env[INHIBIT_SLEEP_ENV];
	if (raw === undefined || raw === '' || raw === '0') {
		return { enabled: false };
	}
	if (raw !== '1') {
		return {
			enabled: false,
			problem: `${INHIBIT_SLEEP_ENV}="${raw}" is not valid: accepted values are "1" (hold a sleep inhibitor while a run is active) and "0" or unset (off). The sleep inhibitor stays off.`,
		};
	}
	if (platform !== 'linux') {
		return {
			enabled: false,
			problem: `${INHIBIT_SLEEP_ENV}=1 is set but the sleep inhibitor is Linux-only (this platform: ${platform}). It stays off: unset ${INHIBIT_SLEEP_ENV}.`,
		};
	}
	return { enabled: true };
}
