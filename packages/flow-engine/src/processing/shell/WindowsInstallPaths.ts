/**
 * Windows install locations the shell strategies look at, derived from the environment (no drive letter literal).
 * Every strategy and WindowsBashEnvironment reads them from here.
 */
import * as path from 'node:path';

/** Reads a Windows variable whatever its casing (the environment of a child process may carry SYSTEMROOT, SystemRoot...). */
function readWindowsVariable(env: Readonly<Record<string, string | undefined>>, name: string): string | undefined {
	const wanted = name.toUpperCase();
	for (const [key, value] of Object.entries(env)) {
		if (key.toUpperCase() === wanted && value !== undefined && value !== '') {
			return value;
		}
	}
	return undefined;
}

/** Known Git for Windows bash.exe locations, in preference order (checked before any PATH scan, see BashShellStrategy). */
export function gitBashWindowsLocations(env: Readonly<Record<string, string | undefined>>): string[] {
	const programFilesRoots = ['ProgramFiles', 'ProgramFiles(x86)']
		.map(name => readWindowsVariable(env, name))
		.filter((root): root is string => root !== undefined);
	const locations: string[] = [];
	for (const root of programFilesRoots) {
		locations.push(path.win32.join(root, 'Git', 'usr', 'bin', 'bash.exe'));
	}
	for (const root of programFilesRoots) {
		locations.push(path.win32.join(root, 'Git', 'bin', 'bash.exe'));
	}
	return locations;
}

/** The Windows directory, from SystemRoot or SYSTEMROOT. Throws when neither is set: there is no safe default to guess. */
export function windowsSystemRoot(env: Readonly<Record<string, string | undefined>>): string {
	const systemRoot = readWindowsVariable(env, 'SystemRoot');
	if (systemRoot === undefined) {
		throw new Error(
			'Cannot locate the Windows directory: neither SystemRoot nor SYSTEMROOT is set in the environment. Set SystemRoot (normally the Windows directory) for this process.',
		);
	}
	return systemRoot;
}
