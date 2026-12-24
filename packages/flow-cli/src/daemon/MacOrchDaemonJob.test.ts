import { describe, expect, it } from 'vitest';

import { type CommandResult, MacOrchDaemonJob } from './MacOrchDaemonJob';

function job(orch: CommandResult, launchctl: CommandResult = { code: 0, stdout: 'Background\n', stderr: '' }) {
	const calls: string[][] = [];
	const instance = new MacOrchDaemonJob({
		runOrch: args => {
			calls.push(args);
			return Promise.resolve(orch);
		},
		runLaunchctl: () => Promise.resolve(launchctl),
		nodePath: '/n/node',
		bundlePath: '/b/flow.cjs',
		daemonDir: '/home/u/.config/flow',
		launchDir: '/home/u',
	});
	return { instance, calls };
}

describe('MacOrchDaemonJob', () => {
	it('reads the launchd session name', async () => {
		expect(await job({ code: 0, stdout: '', stderr: '' }).instance.sessionName()).toBe('Background');
	});

	it('fails loudly when launchctl gives no session name', async () => {
		const { instance } = job({ code: 0, stdout: '', stderr: '' }, { code: 1, stdout: '', stderr: 'boom' });
		await expect(instance.sessionName()).rejects.toThrow(/managername' failed \(exit 1\): boom/);
	});

	it('triggers the flow-daemon job', async () => {
		const { instance, calls } = job({ code: 0, stdout: '', stderr: '' });
		await instance.trigger();
		expect(calls).toEqual([['trigger', 'flow-daemon']]);
	});

	it('a missing job: the error carries the exact orch add line', async () => {
		const { instance } = job({ code: 3, stdout: '', stderr: 'not found' });
		const error = await instance.trigger().then(
			() => new Error('did not reject'),
			(rejected: unknown) => rejected as Error
		);
		expect(error.message).toContain("'flow-daemon' does not exist");
		expect(error.message).toContain('project plugin config');
		expect(error.message).toContain(
			'orch add startup flow-daemon --command "/n/node /b/flow.cjs" --cwd "/home/u" --env FLOW_DAEMON_MODE=1 --timeout 0 --restart-on-exit --liveness-strategy portFile --liveness-port-file "/home/u/.config/flow/config.port"'
		);
	});

	it('orch missing: says so and gives the add line', async () => {
		const { instance } = job({ code: null, stdout: '', stderr: 'orch: spawn orch ENOENT' });
		await expect(instance.trigger()).rejects.toThrow(/'orch' cannot be run \(orch: spawn orch ENOENT\).*orch add startup flow-daemon/s);
	});

	it('orchestrator daemon down: says how to get it back', async () => {
		const { instance } = job({ code: 2, stdout: '', stderr: 'daemon not running' });
		await expect(instance.trigger()).rejects.toThrow(/orchestrator daemon is not running.*log in on the Mac's screen/s);
	});

	it('any other failure carries the orch output', async () => {
		const { instance } = job({ code: 1, stdout: '', stderr: 'weird' });
		await expect(instance.trigger()).rejects.toThrow(/failed \(exit 1\): weird/);
	});
});
