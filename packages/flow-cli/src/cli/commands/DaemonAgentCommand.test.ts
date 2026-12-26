import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runUninstallAgentCommand } from './DaemonAgentCommand';

let out: string[];
let err: string[];

beforeEach(() => {
	out = [];
	err = [];
	vi.spyOn(process.stderr, 'write').mockImplementation(text => {
		err.push(String(text));
		return true;
	});
	vi.spyOn(process, 'exit').mockImplementation(code => {
		throw new Error(`exit ${String(code)}`);
	});
});
afterEach(() => {
	vi.restoreAllMocks();
});

describe('flow daemon uninstall-agent', () => {
	it('reports what it unloaded and deleted', async () => {
		const agent = { plistPath: '/p/x.plist', uninstall: () => Promise.resolve({ unloaded: true, plistRemoved: true }) };
		await runUninstallAgentCommand(agent, text => void out.push(text));
		expect(out.join('')).toContain('unloaded (the daemon it kept alive is stopped), deleted /p/x.plist');
	});

	it('says when there was nothing to remove', async () => {
		const agent = { plistPath: '/p/x.plist', uninstall: () => Promise.resolve({ unloaded: false, plistRemoved: false }) };
		await runUninstallAgentCommand(agent, text => void out.push(text));
		expect(out.join('')).toContain('was not loaded, /p/x.plist did not exist');
	});

	it('fails with the cause, exit 1, when launchctl fails', async () => {
		const agent = { plistPath: '/p/x.plist', uninstall: () => Promise.reject(new Error("'launchctl bootout x' failed (exit 1)")) };
		await expect(runUninstallAgentCommand(agent, text => void out.push(text))).rejects.toThrow('exit 1');
		expect(err.join('')).toContain('Could not uninstall the launchd agent');
		expect(err.join('')).toContain('launchctl bootout');
	});

	it('fails outside macOS, exit 1', async () => {
		await expect(runUninstallAgentCommand(null)).rejects.toThrow('exit 1');
		expect(err.join('')).toContain('exists on macOS only');
	});
});
