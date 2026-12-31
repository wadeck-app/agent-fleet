import * as fs from 'node:fs';
import * as path from 'node:path';
import { type Plugin, defineConfig } from 'vitest/config';

// Vitest setup of the Node packages shared-common and flow-engine; each one only declares its extra aliases.

// Plugin to resolve .js imports to .ts source files during testing
function resolveJsToTs(): Plugin {
	return {
		name: 'resolve-js-to-ts',
		enforce: 'pre',
		resolveId(source, importer) {
			if (!importer || !source.startsWith('.')) {
				return null;
			}
			const tsPath = path.resolve(path.dirname(importer), source.replace(/\.js$/, '.ts'));
			return fs.existsSync(tsPath) ? tsPath : null;
		},
	};
}

// `extraAlias` entries come after the common ones; a specific key must precede its prefix.
export function defineNodePackageVitestConfig(extraAlias: Record<string, string> = {}) {
	return defineConfig({
		plugins: [resolveJsToTs()],
		test: {
			// At most 2 workers locally, so a run cannot saturate the desktop (user rule); CI keeps the vitest default.
			maxWorkers: process.env.CI ? undefined : 2,
			globals: true,
			environment: 'node',
			exclude: ['**/node_modules/**', '**/dist/**'],
		},
		resolve: {
			alias: {
				'test-utils/index': path.resolve(__dirname, '../test-utils/src/index.ts'),
				'test-utils': path.resolve(__dirname, '../test-utils/src'),
				'shared-common': path.resolve(__dirname, 'src'),
				...extraAlias,
			},
			extensions: ['.ts', '.tsx', '', '.jsx', '.json'],
		},
		esbuild: {
			target: 'es2022',
		},
	});
}
