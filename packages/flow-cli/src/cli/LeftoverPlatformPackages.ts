import { statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Before flow-cli became one JavaScript package it came with a platform package holding a Go executable (`flow.exe` / `flow`), unsigned:
 * a company MDM can flag it. An update removes the copy nested in `@wadeck-app/flow-cli`, but a copy installed on its own
 * (a top-level `@wadeck-app/flow-cli-<platform>` of an older global install) stays on disk.
 * `flow cli self-check` says so and gives the command that removes it; nothing is ever deleted here.
 */
export const LEFTOVER_PLATFORM_PACKAGES = [
	'flow-cli-win32-x64',
	'flow-cli-darwin-arm64',
	'flow-cli-linux-x64',
] as const;

export interface LeftoverPlatformPackage {
	/** The package name, e.g. `@wadeck-app/flow-cli-darwin-arm64`. */
	name: string;
	path: string;
}

/** A folder that could not be looked at (permission, I/O): the check cannot say whether the package is there. */
export interface UnreadableLeftoverPath {
	path: string;
	reason: string;
}

export interface LeftoverScan {
	found: LeftoverPlatformPackage[];
	unreadable: UnreadableLeftoverPath[];
}

/** What a path is: there, not there, or unreadable with the reason. Anything but "not there" must never read as "not there". */
export type LeftoverProbe = (path: string) => 'present' | 'absent' | { unreadable: string };

const probeFileSystem: LeftoverProbe = path => {
	try {
		statSync(path);
		return 'present';
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === 'ENOENT' || code === 'ENOTDIR') {
			return 'absent';
		}
		return { unreadable: error instanceof Error ? error.message : String(error) };
	}
};

/** The old platform packages installed next to this package (`<node_modules>/@wadeck-app/flow-cli`), and the paths that could not be read. */
export function scanLeftoverPlatformPackages(scopeDir: string, probe: LeftoverProbe = probeFileSystem): LeftoverScan {
	const scan: LeftoverScan = { found: [], unreadable: [] };
	for (const name of LEFTOVER_PLATFORM_PACKAGES) {
		const path = join(scopeDir, name);
		const state = probe(path);
		if (state === 'present') {
			scan.found.push({ name: `@wadeck-app/${name}`, path });
		} else if (state !== 'absent') {
			scan.unreadable.push({ path, reason: state.unreadable });
		}
	}
	return scan;
}

/** The warning lines for what was found, one per package, each with the exact command that removes it. */
export function leftoverPlatformPackageWarnings(found: readonly LeftoverPlatformPackage[]): string[] {
	return found.map(
		item =>
			`${item.name} is still installed at ${item.path}: it holds the old unsigned flow executable, which flow no longer uses and a company MDM can flag. Fix: npm uninstall -g ${item.name}`
	);
}

/** One line per path the check could not look at, so a leftover is never hidden by a permission problem. */
export function unreadableLeftoverWarnings(unreadable: readonly UnreadableLeftoverPath[]): string[] {
	return unreadable.map(
		item =>
			`could not check ${item.path} for an old platform package (${item.reason}). Fix: make the folder readable, or look for ${item.path} by hand and remove it with npm uninstall -g if it exists`
	);
}
