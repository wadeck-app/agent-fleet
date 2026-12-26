import { describe, expect, it } from 'vitest';

import { buildLaunchAgentPlist } from './MacLaunchAgentPlist';

const input = {
	label: 'com.example.x',
	programArguments: ['/n/node', '/b/flow.cjs'],
	workingDirectory: '/home/u',
	environment: { FLOW_DAEMON_MODE: '1' },
	standardOutPath: '/l/out.log',
	standardErrorPath: '/l/err.log',
};

describe('buildLaunchAgentPlist', () => {
	it('starts at load and restarts after any exit', () => {
		const plist = buildLaunchAgentPlist(input);
		expect(plist).toContain('<key>RunAtLoad</key>\n\t<true/>');
		expect(plist).toContain('<key>KeepAlive</key>\n\t<true/>');
	});

	it('carries the label, program, working directory, environment and log paths', () => {
		const plist = buildLaunchAgentPlist(input);
		expect(plist).toContain('<string>com.example.x</string>');
		expect(plist).toContain('<string>/n/node</string>\n\t\t<string>/b/flow.cjs</string>');
		expect(plist).toContain('<key>WorkingDirectory</key>\n\t<string>/home/u</string>');
		expect(plist).toContain('<key>FLOW_DAEMON_MODE</key>\n\t\t<string>1</string>');
		expect(plist).toContain('<key>StandardOutPath</key>\n\t<string>/l/out.log</string>');
		expect(plist).toContain('<key>StandardErrorPath</key>\n\t<string>/l/err.log</string>');
	});

	it('escapes XML characters and is deterministic', () => {
		const tricky = { ...input, environment: { PATH: '/a&b:/c<d>' } };
		const plist = buildLaunchAgentPlist(tricky);
		expect(plist).toContain('<string>/a&amp;b:/c&lt;d&gt;</string>');
		expect(buildLaunchAgentPlist(tricky)).toBe(plist);
	});
});
