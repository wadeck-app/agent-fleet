/**
 * Documented Windows install locations the shell strategies look at. The one place these literals live: every strategy
 * and WindowsBashEnvironment reads them from here.
 */

/** Known Git for Windows bash.exe locations, in preference order (checked before any PATH scan, see BashShellStrategy). */
export const GIT_BASH_WINDOWS_LOCATIONS: readonly string[] = [
	'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
	'C:\\Program Files (x86)\\Git\\usr\\bin\\bash.exe',
	'C:\\Program Files\\Git\\bin\\bash.exe',
];

/** The Windows directory used when neither SystemRoot nor SYSTEMROOT is set in the environment. */
export const DEFAULT_WINDOWS_SYSTEM_ROOT = 'C:\\Windows';
