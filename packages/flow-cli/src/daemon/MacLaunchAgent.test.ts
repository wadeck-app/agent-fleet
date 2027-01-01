import { describe, expect, it } from 'vitest';

import type { CommandResult } from './CommandRunner';
import { LAUNCH_AGENT_LABEL, type LaunchAgentFileSystem, MacLaunchAgent } from './MacLaunchAgent';

const OK: CommandResult = { code: 0, stdout: '', stderr: '' };
const NOT_FOUND: CommandResult = { code: 113, stdout: '', stderr: 'Could not find service' };
const PLIST = '/Users/u/Library/LaunchAgents/com.wadeck-app.flow-daemon.plist';
const SERVICE = 'gui/501/com.wadeck-app.flow-daemon';

/** Fake launchd: `loaded` follows bootstrap/bootout; `failing` makes one verb fail. */
function setup(options: { files?: Map<string, string>; loaded?: boolean; failing?: Record<string, CommandResult>; accountHome?: string } = {}) {
	const files = options.files ?? new Map<string, string>();
	const calls: string[] = [];
	const notices: string[] = [];
	const directories: string[] = [];
	let loaded = options.loaded ?? false;
	const fileSystem: LaunchAgentFileSystem = {
		read: file => files.get(file) ?? null,
		write: (file, content) => void files.set(file, content),
		makeDirectory: directory => void directories.push(directory),
		remove: file => files.delete(file),
	};
	const agent = new MacLaunchAgent({
		runLaunchctl: args => {
			calls.push(args.join(' '));
			const failure = options.failing?.[args[0] ?? ''];
			if (failure !== undefined) {
				return Promise.resolve(failure);
			}
			switch (args[0]) {
				case 'managername':
					return Promise.resolve({ code: 0, stdout: 'Background\n', stderr: '' });
				case 'print':
					return Promise.resolve(loaded ? OK : NOT_FOUND);
				case 'bootstrap':
					loaded = true;
					return Promise.resolve(OK);
				case 'bootout':
					loaded = false;
					return Promise.resolve(OK);
				case 'kickstart':
					return Promise.resolve(OK);
				default:
					throw new Error(`unexpected launchctl verb ${String(args[0])}`);
			}
		},
		fileSystem,
		uid: 501,
		homeDirectory: '/Users/u',
		accountHomeDirectory: options.accountHome ?? '/Users/u',
		nodePath: '/n/node',
		bundlePath: '/b/flow.cjs',
		daemonDirectory: '/Users/u/.config/flow',
		environment: { PATH: '/usr/local/bin:/usr/bin', XDG_CONFIG_HOME: undefined },
		notify: message => void notices.push(message),
	});
	return { agent, files, calls, notices, directories };
}

describe('MacLaunchAgent', () => {
	it('uses the label and plist path the user can find', () => {
		expect(LAUNCH_AGENT_LABEL).toBe('com.wadeck-app.flow-daemon');
		expect(setup().agent.plistPath).toBe(PLIST);
	});

	it('reads the launchd session name', async () => {
		expect(await setup().agent.sessionName()).toBe('Background');
	});

	it('fails loudly when launchctl gives no session name', async () => {
		const { agent } = setup({ failing: { managername: { code: 1, stdout: '', stderr: 'boom' } } });
		await expect(agent.sessionName()).rejects.toThrow(/managername' failed \(exit 1\): boom/);
	});

	describe('install', () => {
		it('writes the plist, says so with the path and the removal command, bootstraps', async () => {
			const { agent, files, calls, notices } = setup();
			await agent.install();
			const plist = files.get(PLIST);
			expect(plist).toContain('<string>/n/node</string>');
			expect(plist).toContain('<string>/b/flow.cjs</string>');
			expect(plist).toContain('<key>FLOW_DAEMON_MODE</key>');
			expect(plist).toContain('<key>PATH</key>');
			expect(plist).not.toContain('XDG_CONFIG_HOME');
			expect(plist).toContain('/Users/u/.config/flow/logs/');
			expect(notices).toEqual([
				`flow created ${PLIST}: it keeps the flow daemon alive in your graphical session; remove it with \`flow daemon uninstall-agent\``,
			]);
			expect(calls).toEqual([`print ${SERVICE}`, `bootstrap gui/501 ${PLIST}`]);
		});

		it('writes nothing, says nothing and loads nothing when the plist is identical and the agent loaded', async () => {
			const first = setup();
			await first.agent.install();
			const { agent, calls, notices } = setup({ files: first.files, loaded: true });
			await agent.install();
			expect(notices).toEqual([]);
			expect(calls).toEqual([`print ${SERVICE}`]);
		});

		it('bootstraps without rewriting when the plist is identical but not loaded', async () => {
			const first = setup();
			await first.agent.install();
			const { agent, calls, notices } = setup({ files: first.files, loaded: false });
			await agent.install();
			expect(notices).toEqual([]);
			expect(calls).toEqual([`print ${SERVICE}`, `bootstrap gui/501 ${PLIST}`]);
		});

		it('a different plist is rewritten (said as updated) and the loaded agent is reloaded', async () => {
			const { agent, files, calls, notices } = setup({ files: new Map([[PLIST, 'old']]), loaded: true });
			await agent.install();
			expect(files.get(PLIST)).not.toBe('old');
			expect(notices[0]).toMatch(/^flow updated /);
			expect(calls).toEqual([`print ${SERVICE}`, `bootout ${SERVICE}`, `print ${SERVICE}`, `bootstrap gui/501 ${PLIST}`]);
		});

		it('a bootstrap failure names the command, the exit, launchctl text, the plist and the removal command', async () => {
			const { agent } = setup({ failing: { bootstrap: { code: 5, stdout: '', stderr: 'Bootstrap failed: 5: Input/output error' } } });
			const error = await agent.install().then(
				() => new Error('did not reject'),
				(e: unknown) => e as Error
			);
			expect(error.message).toContain(`launchctl bootstrap gui/501 ${PLIST}' failed (exit 5)`);
			expect(error.message).toContain('Input/output error');
			expect(error.message).toContain('log in on the Mac screen');
			expect(error.message).toContain('flow daemon uninstall-agent');
		});

		it('an unexpected print failure is reported, not taken for "not loaded"', async () => {
			const { agent } = setup({ failing: { print: { code: 1, stdout: '', stderr: 'weird' } } });
			await expect(agent.install()).rejects.toThrow(/launchctl print .* failed \(exit 1\): weird/);
		});

		it('refuses when HOME is not the account home (a test home must not load into the real launchd)', async () => {
			const { agent, calls, files } = setup({ accountHome: '/Users/real' });
			await expect(agent.install()).rejects.toThrow(/Refusing to install .*HOME is \/Users\/u but the account home is \/Users\/real/);
			expect(calls).toEqual([]);
			expect(files.size).toBe(0);
		});
	});

	describe('start', () => {
		it('kickstarts the service', async () => {
			const { agent, calls } = setup();
			await agent.start();
			expect(calls).toEqual([`kickstart ${SERVICE}`]);
		});

		it('a kickstart failure is actionable', async () => {
			const { agent } = setup({ failing: { kickstart: { code: 113, stdout: '', stderr: 'Could not find service' } } });
			await expect(agent.start()).rejects.toThrow(/kickstart gui\/501\/com.wadeck-app.flow-daemon' failed \(exit 113\).*launchctl print/);
		});
	});

	describe('supervision', () => {
		it('is supervising only when the plist exists and the agent is loaded', async () => {
			expect(await setup({ files: new Map([[PLIST, 'x']]), loaded: true }).agent.isSupervising()).toBe(true);
			expect(await setup({ files: new Map([[PLIST, 'x']]), loaded: false }).agent.isSupervising()).toBe(false);
			// Another HOME has no plist: the (shared) launchd service is not this home's.
			const noPlist = setup({ loaded: true });
			expect(await noPlist.agent.isSupervising()).toBe(false);
			expect(noPlist.calls).toEqual([]);
		});

		it('stopSupervision boots the agent out, once', async () => {
			const { agent, calls } = setup({ files: new Map([[PLIST, 'x']]), loaded: true });
			expect(await agent.stopSupervision()).toBe(true);
			expect(calls).toEqual([`print ${SERVICE}`, `bootout ${SERVICE}`]);
			expect(await agent.stopSupervision()).toBe(false);
		});

		it('a bootout failure is actionable', async () => {
			const { agent } = setup({ files: new Map([[PLIST, 'x']]), loaded: true, failing: { bootout: { code: 1, stdout: '', stderr: 'denied' } } });
			await expect(agent.stopSupervision()).rejects.toThrow(/launchctl bootout gui\/501\/com.wadeck-app.flow-daemon' failed \(exit 1\): denied/);
		});
	});

	describe('agent of another config folder', () => {
		const otherFolderPlist = (): Map<string, string> =>
			new Map([[PLIST, '<key>XDG_CONFIG_HOME</key>\n\t\t<string>/tmp/probe</string>']]);

		it('install refuses, names the folder and the fix, and changes nothing', async () => {
			const context = setup({ files: otherFolderPlist(), loaded: true });
			const before = context.files.get(PLIST);
			await expect(context.agent.install()).rejects.toThrow(/probe.*uninstall-agent/s);
			expect(context.files.get(PLIST)).toBe(before);
			expect(context.calls.filter(call => call[0] !== 'print')).toEqual([]);
		});

		it('is not supervising this folder, so a stop leaves it loaded', async () => {
			const context = setup({ files: otherFolderPlist(), loaded: true });
			expect(await context.agent.isSupervising()).toBe(false);
			expect(await context.agent.stopSupervision()).toBe(false);
			expect(context.calls.filter(call => call[0] === 'bootout')).toEqual([]);
		});
	});

	describe('uninstall', () => {
		it('boots out and deletes the plist', async () => {
			const { agent, files, calls } = setup({ files: new Map([[PLIST, 'x']]), loaded: true });
			expect(await agent.uninstall()).toEqual({ unloaded: true, plistRemoved: true });
			expect(files.has(PLIST)).toBe(false);
			expect(calls).toEqual([`print ${SERVICE}`, `bootout ${SERVICE}`]);
		});

		it('is a reported no-op when nothing is installed', async () => {
			const { agent } = setup();
			expect(await agent.uninstall()).toEqual({ unloaded: false, plistRemoved: false });
		});

		it('keeps the plist when the bootout fails', async () => {
			const { agent, files } = setup({ files: new Map([[PLIST, 'x']]), loaded: true, failing: { bootout: { code: 1, stdout: '', stderr: 'denied' } } });
			await expect(agent.uninstall()).rejects.toThrow(/denied/);
			expect(files.has(PLIST)).toBe(true);
		});

		it('refuses when HOME is not the account home', async () => {
			const { agent, calls } = setup({ accountHome: '/Users/real' });
			await expect(agent.uninstall()).rejects.toThrow(/Refusing to uninstall/);
			expect(calls).toEqual([]);
		});
	});
});
