import * as fs from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The folder shipped next to the CLI bundle (ci/scripts/copy-bundles.sh); it is the value `--plugins-dir` would take. */
export const BUNDLED_PLUGINS_FOLDER = 'sandbox-plugin';

/**
 * The plugins directory shipped inside the installed flow-cli package, so a plugin source declared without a
 * `pluginsDir` is updated by `flow cli update` alone.
 */
export class BundledPluginsDirectory {
	constructor(
		/** The file of the running CLI (`import.meta.url`). */
		private readonly cliModuleUrl: string,
		private readonly exists: (path: string) => boolean = fs.existsSync
	) {}

	/** Absolute path of the shipped folder, or undefined when there is none (a source checkout). */
	path(): string | undefined {
		const folder = this.searched();
		return this.exists(folder) ? folder : undefined;
	}

	/** The folder when it holds `plugin-<pluginId>/plugin.config.js` for `plugin` (`<pluginId>.<implName>`), else undefined. */
	directoryFor(plugin: string): string | undefined {
		const folder = this.path();
		const pluginId = plugin.split('.')[0] ?? plugin;
		return folder !== undefined && this.exists(join(folder, `plugin-${pluginId}`, 'plugin.config.js'))
			? folder
			: undefined;
	}

	/** Where the daemon looked, for error messages. */
	searched(): string {
		return fileURLToPath(new URL(`./${BUNDLED_PLUGINS_FOLDER}`, this.cliModuleUrl));
	}
}
