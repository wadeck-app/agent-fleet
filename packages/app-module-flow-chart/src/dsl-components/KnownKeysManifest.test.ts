import { generateKnownKeysManifest } from '@wadeck-app/dsl-renderer/build/entriesGenerator';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import entries from './index.js';

const componentsDir = dirname(fileURLToPath(import.meta.url));
const manifestFile = join(componentsDir, 'known-keys.json');
const REGENERATE = 'UPDATE_KNOWN_KEYS=1 npx vitest run src/dsl-components/KnownKeysManifest.test.ts';

// `app-core-cli check` reads this file to judge the `flow-chart:<Component>` nodes of the views (types, keys). It is generated from the props
// interface of each `export function` that carries `@registryCategory`: never edited by hand.
describe('known-keys.json of the flow-chart components', () => {
	it('is the manifest of the annotated components (regenerated with UPDATE_KNOWN_KEYS=1)', async () => {
		const manifest = await generateKnownKeysManifest([componentsDir]);
		if (process.env['UPDATE_KNOWN_KEYS'] === '1') {
			writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
			return;
		}
		expect(existsSync(manifestFile), `known-keys.json is missing: run ${REGENERATE}`).toBe(true);
		// Compared as data: prettier may re-wrap the committed file.
		expect(JSON.parse(readFileSync(manifestFile, 'utf8')), `known-keys.json is stale: run ${REGENERATE}`).toEqual(
			manifest
		);
	});

	it('lists exactly the keys that index.ts registers for each component (no drift between the two)', async () => {
		const manifest = await generateKnownKeysManifest([componentsDir]);
		const registered = Object.fromEntries(entries.map(entry => [entry.name, [...(entry.knownKeys ?? [])].sort()]));
		const generated = Object.fromEntries(
			Object.entries(manifest).map(([name, component]) => [name, [...(component.knownKeys ?? [])].sort()])
		);
		expect(generated).toEqual(registered);
	});
});
