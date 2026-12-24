import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { BundledPluginsDirectory } from './BundledPluginsDirectory.js';

const CLI_URL = pathToFileURL(join(fileURLToPath(new URL('.', import.meta.url)), 'cli', 'flow.cjs')).href;
const FOLDER = join(fileURLToPath(new URL('.', import.meta.url)), 'cli', 'sandbox-plugin');

describe('BundledPluginsDirectory', () => {
	it('resolves sandbox-plugin next to the CLI bundle when it exists', () => {
		const existing = new Set([FOLDER]);

		expect(new BundledPluginsDirectory(CLI_URL, path => existing.has(path)).path()).toBe(FOLDER);
	});

	it('is undefined when the folder is absent (a source checkout), and says where it looked', () => {
		const directory = new BundledPluginsDirectory(CLI_URL, () => false);

		expect(directory.path()).toBeUndefined();
		expect(directory.directoryFor('sandbox.exec')).toBeUndefined();
		expect(directory.searched()).toBe(FOLDER);
	});

	it('serves a plugin only when plugin-<id>/plugin.config.js is in the folder', () => {
		const existing = new Set([FOLDER, join(FOLDER, 'plugin-sandbox', 'plugin.config.js')]);
		const directory = new BundledPluginsDirectory(CLI_URL, path => existing.has(path));

		expect(directory.directoryFor('sandbox.exec')).toBe(FOLDER);
		expect(directory.directoryFor('other.exec')).toBeUndefined();
	});
});
