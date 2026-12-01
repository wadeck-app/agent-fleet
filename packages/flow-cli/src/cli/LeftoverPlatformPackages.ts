import { existsSync } from 'node:fs';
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

/** The old platform packages installed next to this package (`<node_modules>/@wadeck-app/flow-cli`); empty when there is none. */
export function findLeftoverPlatformPackages(
	scopeDir: string,
	exists: (path: string) => boolean = existsSync
): LeftoverPlatformPackage[] {
	return LEFTOVER_PLATFORM_PACKAGES.filter(name => exists(join(scopeDir, name))).map(name => ({
		name: `@wadeck-app/${name}`,
		path: join(scopeDir, name),
	}));
}

/** The warning lines for what was found, one per package, each with the exact command that removes it. */
export function leftoverPlatformPackageWarnings(found: readonly LeftoverPlatformPackage[]): string[] {
	return found.map(
		item =>
			`${item.name} is still installed at ${item.path}: it holds the old unsigned flow executable, which flow no longer uses and a company MDM can flag. Fix: npm uninstall -g ${item.name}`
	);
}
