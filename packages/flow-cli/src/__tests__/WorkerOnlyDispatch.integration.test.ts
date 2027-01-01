/**
 * `queue.concurrency: 0` means "only the workers I start": against the REAL bundle and a private daemon, a run stays queued
 * while no worker is connected (the daemon forks none), and a worker started with `flow worker` runs it.
 */
import { addProject, defaultRegistryDir } from '@wadeck-app/project-sdk';
import { removeTempDirectory } from 'flow-core/testing';
import { type ChildProcess, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { createIsolatedCliEnv } from '../test-utils/IsolatedCliEnv';
import { armLeakGuardBeforeAll } from '../test-utils/LeakGuardHooks';
import { processLeakGuard } from '../test-utils/ProcessLeakGuard';
import { observeFor, pollUntil } from '../test-utils/WaitHelpers';

armLeakGuardBeforeAll();

const bundleDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist-bundle');

describe('queue.concurrency: 0 (standalone bundle, private daemon)', () => {
	it('keeps a run queued without forking a worker, then runs it on the worker the user starts', { timeout: 180_000 }, async () => {
		const isolation = createIsolatedCliEnv();
		const installDir = mkdtempSync(join(tmpdir(), 'flow-own-worker-install-'));
		processLeakGuard.watch(installDir);
		const projectDir = realpathSync(mkdtempSync(join(tmpdir(), 'flow-own-worker-project-')));
		const configHome = mkdtempSync(join(tmpdir(), 'flow-own-worker-config-'));
		copyFileSync(join(bundleDir, 'flow.cjs'), join(installDir, 'flow.cjs'));
		copyFileSync(join(bundleDir, 'worker.cjs'), join(installDir, 'worker.cjs'));
		await addProject(defaultRegistryDir({ XDG_CONFIG_HOME: configHome }), { name: 'own-worker', path: projectDir });
		mkdirSync(join(configHome, 'flow'), { recursive: true });
		writeFileSync(join(configHome, 'flow', 'config.yml'), 'queue:\n  concurrency: 0\n');
		writeFileSync(
			join(projectDir, 'own.yml'),
			'id: own\nversion: "1.0.0"\nname: own\nworkspace: in-place\nsteps:\n  - id: only\n    name: Only\n    type: script\n    shell: bash\n    script: echo hello\n'
		);

		const env: NodeJS.ProcessEnv = { ...isolation.env, XDG_CONFIG_HOME: configHome, FLOW_DAEMON_PORT: '0' };
		for (const name of ['NODE_OPTIONS', 'VITEST', 'VITEST_WORKER_ID', 'FLOW_CONFIG', 'FLOW_CONFIG_DIR', 'NODE_PATH']) {
			delete env[name];
		}
		const start = (args: string[]): ChildProcess =>
			spawn(process.execPath, [join(installDir, 'flow.cjs'), ...args], { cwd: projectDir, env, windowsHide: true });
		const flow = (args: string[]): Promise<string> =>
			new Promise((done, reject) => {
				const child = start(args);
				let output = '';
				child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
				child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
				child.on('error', reject);
				child.on('close', () => done(output));
			});

		let worker: ChildProcess | undefined;
		try {
			const runId = (await flow(['run', 'own.yml', '--quiet', '--json'])).trim();
			// Past the 3 s after which a declared source is given up on, and many dispatch re-checks
			await observeFor(8_000);
			const queued = await flow(['history']);
			const workers = await flow(['worker', 'list']);
			expect(queued, runId).not.toMatch(/completed|failed/);
			expect(workers).toContain('No worker is connected');

			worker = start(['worker']);
			let history = '';
			await pollUntil(
				async () => {
					history = await flow(['history']);
					return /completed|failed/.test(history);
				},
				{ timeoutMs: 60_000, intervalMs: 1_000 }
			);
			expect(history).toContain('completed');
		} finally {
			worker?.kill();
			await flow(['stop']).catch(() => undefined);
			for (const dir of [isolation.root, installDir, projectDir, configHome]) {
				removeTempDirectory(dir);
			}
		}
	});
});
