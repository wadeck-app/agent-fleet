import * as fs from 'node:fs';
import * as path from 'node:path';
import { type Plugin, defineConfig } from 'vitest/config';

// Vitest setup of the app-module packages (app-module-flow and app-module-flow-chart); each one only declares its aliases.

// Resolve relative .js imports to .ts/.tsx sources (the plugin packages import their TypeScript through .js specifiers).
function resolveJsToTs(): Plugin {
	return {
		name: 'resolve-js-to-ts',
		enforce: 'pre',
		resolveId(source, importer) {
			if (!importer || !source.startsWith('.') || !source.endsWith('.js')) {
				return null;
			}
			const base = path.resolve(path.dirname(importer), source.replace(/\.js$/, ''));
			for (const ext of ['.ts', '.tsx']) {
				if (fs.existsSync(base + ext)) {
					return base + ext;
				}
			}
			return null;
		},
	};
}

// `alias`: a specific entry must come first, a plain 'flow-core' key would also capture 'flow-core/testing'.
export function defineModuleVitestConfig(alias: Record<string, string>) {
	// Two projects: the backend and the pure logic run in Node, the React components need a DOM.
	return defineConfig({
		plugins: [resolveJsToTs()],
		resolve: { alias },
		esbuild: { jsx: 'automatic' },
		test: {
			// At most 2 workers locally, so a run cannot saturate the desktop (user rule); CI keeps the vitest default.
			maxWorkers: process.env.CI ? undefined : 2,
			globals: true,
			restoreMocks: true,
			// An integration test may start a real app-core server and run `app-core-cli package`.
			testTimeout: 30_000,
			projects: [
				{
					extends: true,
					test: {
						name: 'node',
						environment: 'node',
						include: ['src/**/*.test.ts'],
					},
				},
				{
					extends: true,
					test: {
						name: 'dom',
						environment: 'jsdom',
						include: ['src/**/*.test.tsx'],
						// Relative to the root of the package that runs.
						setupFiles: ['./src/dsl-components/testing/TestSetup.ts'],
					},
				},
			],
		},
	});
}
