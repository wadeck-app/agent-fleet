import { removeTempDirectory } from 'flow-core/testing';
import type { ChildProcess } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { spawnDaemonBackground } from './DaemonBackgroundSpawner';

const harness = vi.hoisted(() => ({ fakeDaemonScript: '', spawned: [] as unknown[] }));

// The real spawn() is used (that is what is under test), but the process it starts is a harmless node script, never the
// flow bundle: only the command line is replaced, the options (detached, stdio, env) are passed on untouched.
// These tests are about the direct spawn: on a macOS machine the real LaunchAgent (launchctl) must not be reached. The agent path has its own tests.
vi.mock('../../daemon/MacLaunchAgent', async importOriginal => {
	const actual = await importOriginal<typeof import('../../daemon/MacLaunchAgent')>();
	return {
		...actual,
		createRealMacLaunchAgent: () => ({
			sessionName: () => Promise.resolve('Aqua'),
			install: () => Promise.reject(new Error('the LaunchAgent must not be installed by this test')),
			kickstart: () => Promise.reject(new Error('the LaunchAgent must not be kickstarted by this test')),
		}),
	};
});
vi.mock('node:child_process', async importOriginal => {
	const actual = await importOriginal<typeof import('node:child_process')>();
	return {
		...actual,
		spawn: (command: string, _args: string[], options: Record<string, unknown>) => {
			const child = actual.spawn(command, [harness.fakeDaemonScript], options);
			harness.spawned.push(child);
			return child;
		},
	};
});

let dir: string;

beforeEach(() => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-spawner-pgid-'));
	harness.spawned = [];
	harness.fakeDaemonScript = path.join(dir, 'fake-daemon.cjs');
	// Publishes the port file like a daemon coming up, then stays alive until killed (60 s at most).
	fs.writeFileSync(
		harness.fakeDaemonScript,
		`require('node:fs').writeFileSync(require('node:path').join(${JSON.stringify(dir)}, 'config.port'), '1');\nsetTimeout(() => {}, 60000);\n`
	);
});
afterEach(() => {
	for (const child of harness.spawned as ChildProcess[]) {
		if (child.pid !== undefined) {
			try {
				process.kill(child.pid, 'SIGKILL');
			} catch {
				// already gone
			}
		}
	}
	removeTempDirectory(dir);
});

function processGroupOf(pid: number): number {
	return Number(
		execFileSync('ps', ['-o', 'pgid=', '-p', String(pid)], { encoding: 'utf8', windowsHide: true }).trim()
	);
}

// ps and process groups are POSIX only: on Windows the daemon is started through wscript.exe instead.
describe.skipIf(process.platform === 'win32')(
	'spawnDaemonBackground process group (POSIX, real spawn, stand-in child)',
	() => {
		it('starts the daemon as the leader of its own process group, not in the group of the caller', async () => {
			await expect(spawnDaemonBackground(dir, 10_000)).resolves.toBe(true);

			const child = harness.spawned[0] as ChildProcess;
			expect(child.pid).toBeTypeOf('number');
			const childGroup = processGroupOf(child.pid!);
			expect(childGroup).not.toBe(processGroupOf(process.pid));
			// setsid(): the child leads a new group whose id is its own pid.
			expect(childGroup).toBe(child.pid);
		});
	}
);
