import { writePortFile } from '@wadeck-app/singleton-daemon-kit';
import { removeTempDirectory } from 'flow-core/testing';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { armLauncherScriptLeakGuard } from '../../test-utils/LauncherScriptLeakGuard';
import { spawnDaemonBackground } from './DaemonBackgroundSpawner';

const harness = vi.hoisted(() => ({ spawn: vi.fn(), tmpdirOverride: null as string | null }));
vi.mock('node:child_process', () => ({ spawn: harness.spawn }));
// On Windows the direct-spawn path writes its launcher script to os.tmpdir(): keep it inside the test directory.
vi.mock('node:os', async importOriginal => {
	const actual = await importOriginal<typeof import('node:os')>();
	return { ...actual, tmpdir: () => harness.tmpdirOverride ?? actual.tmpdir() };
});

armLauncherScriptLeakGuard();

let dir: string;
beforeEach(() => {
	harness.spawn.mockReset();
	harness.tmpdirOverride = null;
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-spawner-mac-'));
	harness.tmpdirOverride = dir;
});
afterEach(() => {
	removeTempDirectory(dir);
});

const clock = () => {
	let nowMs = 0;
	return {
		now: () => nowMs,
		sleep: (ms: number) => {
			nowMs += ms;
			return Promise.resolve();
		},
	};
};

function fakeAgent(session: string, order: string[], kickstart?: () => Promise<void>) {
	return {
		sessionName: () => {
			order.push('sessionName');
			return Promise.resolve(session);
		},
		install: () => {
			order.push('install');
			return Promise.resolve();
		},
		kickstart:
			kickstart ??
			(async () => {
				order.push('kickstart');
				await writePortFile(dir, 1234, process.pid);
			}),
	};
}

describe('spawnDaemonBackground on macOS', () => {
	it('outside Aqua: installs then kickstarts the LaunchAgent and does not spawn', async () => {
		const order: string[] = [];
		const started = await spawnDaemonBackground(dir, 2000, {
			...clock(),
			platform: 'darwin',
			macLaunchAgent: fakeAgent('Background', order),
		});
		expect(started).toBe(true);
		expect(order).toEqual(['sessionName', 'install', 'kickstart']);
		expect(harness.spawn).not.toHaveBeenCalled();
	});

	it('in Aqua: spawns directly, the LaunchAgent is not used', async () => {
		const order: string[] = [];
		harness.spawn.mockImplementation(() => {
			void writePortFile(dir, 1234, process.pid);
			return Object.assign(new EventEmitter(), { unref: () => undefined, pid: 4242 });
		});
		await spawnDaemonBackground(dir, 2000, { platform: 'darwin', macLaunchAgent: fakeAgent('Aqua', order) });
		expect(order).toEqual(['sessionName']);
		expect(harness.spawn).toHaveBeenCalledTimes(1);
	});

	it('propagates a missing gui domain error and never falls back to a direct spawn', async () => {
		const order: string[] = [];
		const agent = fakeAgent('Background', order, () =>
			Promise.reject(new Error('launchd domain gui/501 does not exist. Log in once on the Mac screen'))
		);
		await expect(spawnDaemonBackground(dir, 2000, { ...clock(), platform: 'darwin', macLaunchAgent: agent })).rejects.toThrow(
			/gui\/501 does not exist/
		);
		expect(harness.spawn).not.toHaveBeenCalled();
	});

	it('does not touch the LaunchAgent on other platforms', async () => {
		const order: string[] = [];
		harness.spawn.mockImplementation(() => {
			void writePortFile(dir, 1234, process.pid);
			return Object.assign(new EventEmitter(), { unref: () => undefined, pid: 4242 });
		});
		await spawnDaemonBackground(dir, 2000, { platform: 'linux', macLaunchAgent: fakeAgent('Background', order) });
		expect(order).toEqual([]);
		expect(harness.spawn).toHaveBeenCalledTimes(1);
	});
});
