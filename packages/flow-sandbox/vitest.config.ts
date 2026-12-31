import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const flowCliSource = fileURLToPath(new URL('../flow-cli/src', import.meta.url));

export default defineConfig({
	test: {
		// At most 2 workers locally, so a run cannot saturate the desktop (user rule); CI keeps the vitest default.
		maxWorkers: process.env.CI ? undefined : 2,
		include: ['src/**/*.test.ts'],
		exclude: ['**/node_modules/**', '**/dist/**'],
		// A sequence against the sbx mock is a dozen child processes, and a busy machine makes each of them slow: the
		// 5 s default failed a correct test. This is a bound for a hang, not a wait; the tests that look for a hang
		// carry their own short limits (execTimeoutMs, timeoutMs).
		testTimeout: 30_000,
		coverage: {
			provider: 'v8',
			reporter: ['text'],
			include: ['src/**/*.ts'],
			exclude: ['src/**/*.test.ts'],
		},
	},
	resolve: {
		// Same mapping as `paths` in tsconfig.shared.json: the exec variant tests run the engine's real McpServer.
		// `flow-cli/src/...` is the spelling Node resolves through the workspace link (ExecMain, DaemonFrameFit): same folder.
		alias: [
			{ find: /^flow-cli\/src\//, replacement: flowCliSource + '/' },
			{ find: 'flow-cli', replacement: flowCliSource },
		],
	},
});
