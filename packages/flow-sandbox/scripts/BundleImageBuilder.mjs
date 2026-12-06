#!/usr/bin/env node

/**
 * Bundles image/build-image.mjs and the TypeScript it imports into ONE plain ES module, so a machine with only node and sbx (no
 * checkout, no node_modules, no tsx) can build the sandbox image: copy image/ (with opt-flow/, built by BuildInnerBundles.mjs) and
 * the bundle together, then run `node build-image.bundle.mjs --tag flow-sandbox:m9` from the image folder.
 *
 * Writes image/build-image.bundle.mjs (untracked build output). Fails when opt-flow/ is missing: the bundle would build an
 * image without the worker.
 *
 * Usage (repository root): node --import tsx packages/flow-sandbox/scripts/BundleImageBuilder.mjs
 */
import { build } from 'esbuild';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const imageDirectory = path.join(packageDirectory, 'image');
for (const file of ['worker.cjs', 'inner-bridge.cjs', 'mcp-server.cjs']) {
	if (!existsSync(path.join(imageDirectory, 'opt-flow', file))) {
		throw new Error(
			`image/opt-flow/${file} is missing: run \`node --import tsx packages/flow-sandbox/scripts/BuildInnerBundles.mjs\` first.`
		);
	}
}
const outfile = path.join(imageDirectory, 'build-image.bundle.mjs');
await build({
	entryPoints: [path.join(imageDirectory, 'build-image.mjs')],
	outfile,
	bundle: true,
	platform: 'node',
	format: 'esm',
	target: 'node20',
	// import.meta.url must stay the url of the bundle (image/ is found next to it), so no shim and no define.
	logLevel: 'warning',
});
console.log(`build-image.bundle.mjs: ${Math.round(statSync(outfile).size / 1024)} KB`);
