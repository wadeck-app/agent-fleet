import * as fs from 'node:fs';

/** Tells whether a module is the script node was asked to run. */
export class EntryPoint {
	/**
	 * Node gives the main module its real path but leaves argv[1] as typed, so both are compared through realpath
	 * (on macOS the tmpdir is a symlink: a bundle run from it would otherwise exit 0 without doing anything).
	 */
	static isInvoked(scriptArgument: string | undefined, modulePath: string): boolean {
		if (scriptArgument === undefined) {
			return false;
		}
		if (scriptArgument === modulePath) {
			return true;
		}
		// Node also accepts a script path without its extension, which names no file as such.
		if (!fs.existsSync(scriptArgument) || !fs.existsSync(modulePath)) {
			return false;
		}
		return fs.realpathSync(scriptArgument) === fs.realpathSync(modulePath);
	}
}
