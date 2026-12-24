import { describe, expect, it } from 'vitest';

import { type LaunchctlResult, MacLaunchAgent, type MacLaunchAgentDeps } from './MacLaunchAgent';

const OK: LaunchctlResult = { code: 0, stdout: '', stderr: '' };

function setup(
	respond: (args: string[]) => LaunchctlResult = () => OK,
	overrides: Partial<MacLaunchAgentDeps> = {}
) {
	const calls: string[][] = [];
	const files = new Map<string, string>();
	const written: { file: string; mode: number }[] = [];
	const agent = new MacLaunchAgent({
		runLaunchctl: args => {
			calls.push(args);
			return Promise.resolve(respond(args));
		},
		readFile: file => files.get(file) ?? null,
		writeFileAtomic: (file, content, mode) => {
			files.set(file, content);
			written.push({ file, mode });
		},
		removeFile: file => {
			files.delete(file);
		},
		makeDirectory: () => undefined,
		uid: 501,
		homeDir: '/Users/me',
		nodePath: '/opt/node/bin/node',
		bundlePath: '/Users/me/.flow/flow.cjs',
		pathEnv: '/usr/local/bin:/usr/bin',
		logsDir: '/Users/me/.config/flow/logs',
		...overrides,
	});
	return { agent, calls, files, written };
}

const PLIST = '/Users/me/Library/LaunchAgents/app.flow.daemon.plist';

describe('MacLaunchAgent', () => {
	it('reads the session name from launchctl managername', async () => {
		const { agent, calls } = setup(() => ({ code: 0, stdout: 'Background\n', stderr: '' }));
		expect(await agent.sessionName()).toBe('Background');
		expect(calls).toEqual([['managername']]);
	});

	it('fails loudly when managername fails', async () => {
		const { agent } = setup(() => ({ code: 1, stdout: '', stderr: 'boom' }));
		await expect(agent.sessionName()).rejects.toThrow(/managername.*boom/);
	});

	it('renders a plist with RunAtLoad, FLOW_DAEMON_MODE, absolute paths and no KeepAlive', () => {
		const { agent } = setup();
		const plist = agent.renderPlist();
		expect(plist).toContain('<key>RunAtLoad</key>\n\t<true/>');
		expect(plist).toContain('<key>FLOW_DAEMON_MODE</key>\n\t\t<string>1</string>');
		expect(plist).toContain('<string>/opt/node/bin/node</string>\n\t\t<string>/Users/me/.flow/flow.cjs</string>');
		expect(plist).toContain('<string>/usr/local/bin:/usr/bin</string>');
		expect(plist).toContain('<string>/Users/me/.config/flow/logs/launchagent.stderr.log</string>');
		expect(plist).toContain('<string>app.flow.daemon</string>');
		expect(plist).not.toContain('KeepAlive');
	});

	it('XML-escapes the values it embeds', () => {
		const { agent } = setup(() => OK, { pathEnv: '/a&b:/c<d>:"q"' });
		const plist = agent.renderPlist();
		expect(plist).toContain('/a&amp;b:/c&lt;d&gt;:&quot;q&quot;');
		expect(plist).not.toContain('/a&b');
	});

	it('install writes the plist (0644), unloads the old definition, then bootstraps into gui/<uid>', async () => {
		const { agent, calls, files, written } = setup();
		await agent.install();
		expect(written).toEqual([{ file: PLIST, mode: 0o644 }]);
		expect(files.get(PLIST)).toBe(agent.renderPlist());
		expect(calls).toEqual([
			['bootout', 'gui/501/app.flow.daemon'],
			['bootstrap', 'gui/501', PLIST],
		]);
	});

	it('install leaves an identical plist alone and only bootstraps', async () => {
		const { agent, calls, files, written } = setup();
		files.set(PLIST, agent.renderPlist());
		await agent.install();
		expect(written).toEqual([]);
		expect(calls).toEqual([['bootstrap', 'gui/501', PLIST]]);
	});

	it('tolerates a bootstrap of an already loaded service', async () => {
		const { agent, calls } = setup(args =>
			args[0] === 'bootstrap' ? { code: 5, stdout: '', stderr: 'Bootstrap failed: 5: Input/output error' } : OK
		);
		await agent.install();
		expect(calls.at(-1)).toEqual(['print', 'gui/501/app.flow.daemon']);
	});

	it('throws with stderr and a fix when bootstrap fails and the service is not loaded', async () => {
		const { agent } = setup(args => (args[0] === 'bootstrap' || args[0] === 'print' ? { code: 5, stdout: '', stderr: 'bad plist' } : OK));
		await expect(agent.install()).rejects.toThrow(/bad plist[\s\S]*plutil -lint/);
	});

	it('reports a missing gui domain explicitly on bootstrap', async () => {
		const { agent } = setup(args =>
			args[0] === 'bootstrap' ? { code: 125, stdout: '', stderr: 'Bootstrap failed: 125: Domain does not exist' } : OK
		);
		await expect(agent.install()).rejects.toThrow(/gui\/501 does not exist[\s\S]*Log in once on the Mac's screen/);
	});

	it('kickstart runs launchctl kickstart gui/<uid>/<label>', async () => {
		const { agent, calls } = setup();
		await agent.kickstart();
		expect(calls).toEqual([['kickstart', 'gui/501/app.flow.daemon']]);
	});

	it('reports a missing gui domain explicitly on kickstart', async () => {
		const { agent } = setup(() => ({ code: 113, stdout: '', stderr: 'Could not find domain for gui/501' }));
		await expect(agent.kickstart()).rejects.toThrow(/gui\/501 does not exist[\s\S]*Log in once/);
	});

	it('kickstart surfaces any other failure with its stderr', async () => {
		const { agent } = setup(() => ({ code: 3, stdout: '', stderr: 'No such process' }));
		await expect(agent.kickstart()).rejects.toThrow(/exit 3\): No such process/);
	});

	it('uninstall boots out and removes the plist', async () => {
		const { agent, calls, files } = setup();
		files.set(PLIST, 'x');
		await agent.uninstall();
		expect(calls).toEqual([['bootout', 'gui/501/app.flow.daemon']]);
		expect(files.has(PLIST)).toBe(false);
	});
});
