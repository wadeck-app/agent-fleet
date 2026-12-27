import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import type { DeviceAccess, HostFacts } from '../workspace/HostFacts';
import { SandboxError } from '../common/SandboxError';
import type {
	NetworkPolicySummary,
	SbxDiagnoseCheck,
	SbxDiagnoseReport,
	SbxIntrospection,
	SbxVersionInfo,
	SettingValue,
} from './SbxIntrospection';
import { SbxOutputParser } from './SbxOutputParser';
import { type PrerequisiteFinding, type PrerequisiteReport, SbxPrerequisiteCheck } from './SbxPrerequisiteCheck';
import { MOCK_SBX_PATH, MockSbxHarness } from '../testing/sbx-support/MockSbxHarness';
import { SbxFixtures } from '../testing/sbx-support/SbxFixtures';

// Two kinds of test. The ones that read the real texts a failing sbx prints (garbage output, missing executable,
// wrong version, daemon down) go through the sbx mock, where every call is a child process. The ones that check what
// the check makes of a given state (network mode, ssh forwarding, diagnose statuses) feed it that state directly.

// The mock tests are independent (each harness has its own state directory), so they run concurrently; the
// `onTestFinished` of the test context disposes what a test created.

/** Runs the check against the mock; `binaryPath` may be built from the harness (a script to run instead of the mock). */
async function checkWithMock(
	onTestFinished: (cleanup: () => void) => void,
	scenario?: string,
	acceptSshAgentForwarding = false,
	binaryPath: string | ((created: MockSbxHarness) => string) = MOCK_SBX_PATH
): Promise<{ report: PrerequisiteReport; harness: MockSbxHarness }> {
	const harness = new MockSbxHarness(scenario);
	onTestFinished(() => harness.dispose());
	const resolved = typeof binaryPath === 'string' ? binaryPath : binaryPath(harness);
	const report = await new SbxPrerequisiteCheck(harness.runtime({ binaryPath: resolved }), {
		acceptSshAgentForwarding,
	}).run();
	return { report, harness };
}

/** A script standing in for sbx, written in a directory owned by the harness. */
function scriptBinary(name: string, source: string): (created: MockSbxHarness) => string {
	return created => {
		const file = path.join(created.makeDirectory(), name);
		fs.writeFileSync(file, source);
		return file;
	};
}

/** The healthy state of the captured sbx 0.51.0 machine, with the parts a test changes. */
class StateIntrospection implements SbxIntrospection {
	readonly reads: string[] = [];
	diagnose: SbxDiagnoseCheck[] = [
		...new SbxOutputParser().parseDiagnose(new SbxFixtures().stdout('diagnose-json')).checks,
	];
	policy: NetworkPolicySummary = { mode: 'restricted', allowedResourceCount: 195, deniedResourceCount: 0 };
	ssh: SettingValue | undefined = true;
	version = '0.51.0';
	/** What `sbx settings get secret.allowPlaintextHTTP` answers: its stdout text, or the error it fails with. */
	plaintext: string | SandboxError = 'localhost';

	patchCheck(name: string, patch: Partial<SbxDiagnoseCheck>): void {
		this.diagnose = this.diagnose.map(check => (check.name === name ? { ...check, ...patch } : check));
	}

	readVersion(): Promise<SbxVersionInfo> {
		this.reads.push('version');
		return Promise.resolve({ version: this.version, commit: undefined, binaryPath: '/stub/sbx' });
	}

	readDiagnose(): Promise<SbxDiagnoseReport> {
		this.reads.push('diagnose');
		return Promise.resolve({ checks: this.diagnose });
	}

	readNetworkPolicy(): Promise<NetworkPolicySummary> {
		this.reads.push('policy');
		return Promise.resolve(this.policy);
	}

	readSettingText(key: string): Promise<string> {
		this.reads.push(`setting-text:${key}`);
		return this.plaintext instanceof SandboxError
			? Promise.reject(this.plaintext)
			: Promise.resolve(this.plaintext);
	}

	readSetting(): Promise<SettingValue | undefined> {
		this.reads.push('setting');
		return Promise.resolve(this.ssh);
	}
}

function checkState(state: StateIntrospection, acceptSshAgentForwarding = false): Promise<PrerequisiteReport> {
	return new SbxPrerequisiteCheck(state, { acceptSshAgentForwarding }).run();
}

function finding(report: PrerequisiteReport, id: PrerequisiteFinding['id']): PrerequisiteFinding {
	const found = report.findings.filter(candidate => candidate.id === id);
	if (found.length !== 1 || found[0] === undefined) {
		throw new Error(
			`Expected exactly one "${id}" finding, got ${found.length}. All: ${report.findings.map(f => f.id).join(', ')}`
		);
	}
	return found[0];
}

describe('SbxPrerequisiteCheck against the sbx mock', () => {
	it.concurrent(
		'on a machine with the sbx defaults: passes the checks, warns about the permissive network policy, errors on the default ssh forwarding, and only runs read-only sbx commands',
		async ({ onTestFinished }) => {
			const { report, harness } = await checkWithMock(onTestFinished);

			expect(report.findings.map(f => [f.id, f.severity])).toEqual([
				['version', 'ok'],
				['daemon', 'ok'],
				['signed-in', 'ok'],
				['policy-initialized', 'ok'],
				['network-mode', 'warning'],
				['ssh-agent-forwarding-enabled', 'error'],
			]);
			expect(report.ok).toBe(false);
			const verbs = new Set(harness.calls().map(call => call.argv.slice(0, 2).join(' ')));
			expect([...verbs].sort()).toEqual(['diagnose --json', 'policy ls', 'settings ls', 'version']);
		}
	);

	it.concurrent(
		'passes completely with ssh forwarding off and a deny-all policy, the network mode being info',
		async ({ onTestFinished }) => {
			const { report } = await checkWithMock(onTestFinished, 'ssh-off,network-deny-all');

			expect(report.ok).toBe(true);
			expect(report.findings.map(f => [f.id, f.severity])).toEqual([
				['version', 'ok'],
				['daemon', 'ok'],
				['signed-in', 'ok'],
				['policy-initialized', 'ok'],
				['network-mode', 'info'],
				['ssh-agent-forwarding-off', 'ok'],
			]);
			expect(finding(report, 'network-mode').message).toBe(
				'Machine network policy is deny-all: a sandbox reaches only the hosts opened for it.'
			);
			expect(finding(report, 'version').message).toBe(`sbx 0.51.0 at ${MOCK_SBX_PATH}.`);
		}
	);

	it.concurrent(
		'errors, with the sbx text, when the network policy or the settings cannot be read',
		async ({ onTestFinished }) => {
			const policy = (await checkWithMock(onTestFinished, 'ssh-off,policy-garbage')).report;
			const unreadable = finding(policy, 'network-policy-unreadable');
			expect(unreadable.severity).toBe('error');
			expect(unreadable.message).toContain('Cannot read the machine network policy');
			expect(unreadable.message).toContain(
				'`sbx policy ls --json` did not print valid JSON: "policy: this is not JSON"'
			);
			expect(policy.ok).toBe(false);

			const settings = (await checkWithMock(onTestFinished, 'settings-garbage,network-deny-all')).report;
			const ssh = finding(settings, 'ssh-setting-unreadable');
			expect(ssh.message).toContain('Cannot read the sbx setting ssh.agentForwardingEnabled');
			expect(ssh.message).toContain('`sbx settings ls --json` did not print valid JSON');
		}
	);

	it.concurrent(
		'reports a missing executable with where to get it and how to point to it, an executable that is not sbx, and one whose version command fails, and stops',
		async ({ onTestFinished }) => {
			let missing = '';
			const absent = (
				await checkWithMock(onTestFinished, undefined, false, created => {
					missing = path.join(created.makeDirectory(), 'sbx.exe');
					return missing;
				})
			).report;
			expect(absent.ok).toBe(false);
			expect(absent.findings.map(f => f.id)).toEqual(['binary-missing']);
			expect(missing).not.toBe('');
			expect(finding(absent, 'binary-missing').message).toContain(
				`The sbx executable configured through the "binaryPath" option does not exist: "${missing}"`
			);
			expect(finding(absent, 'binary-missing').message).toContain(
				'Fix the path or remove the setting to use the default location'
			);

			const harness = new MockSbxHarness();
			onTestFinished(() => harness.dispose());
			const emptyHome = harness.makeDirectory('empty-home-');
			const env = { PATH: emptyHome, LOCALAPPDATA: emptyHome };
			const searched = await new SbxPrerequisiteCheck(
				harness.runtime({ binaryPath: undefined, env, platform: 'win32' }),
				{ acceptSshAgentForwarding: false }
			).run();
			const searchMessage = finding(searched, 'binary-missing').message;
			expect(searchMessage).toContain('The sbx executable (Docker Sandboxes) was not found. Looked in:');
			expect(searchMessage).toContain(path.win32.join(emptyHome, 'DockerSandboxes', 'bin', 'sbx.exe'));
			expect(searchMessage).toContain(
				'Install sbx 0.51.0, 0.55.0 and 0.57.0 (v0.51.0: https://github.com/docker/sbx-releases/releases/tag/v0.51.0, v0.55.0: https://github.com/docker/sbx-releases/releases/tag/v0.55.0, v0.57.0: https://github.com/docker/sbx-releases/releases/tag/v0.57.0)'
			);
			expect(searchMessage).toContain('set the SBX_PATH environment variable');

			const notSbx = (
				await checkWithMock(
					onTestFinished,
					undefined,
					false,
					scriptBinary('not-sbx.mjs', 'console.log("hello");\n')
				)
			).report;
			expect(notSbx.findings.map(f => f.id)).toEqual(['version-unreadable']);
			expect(finding(notSbx, 'version-unreadable').message).toContain(
				'Cannot read the sbx version: Cannot read the sbx version from `sbx version` output: "hello"'
			);

			const failing = (
				await checkWithMock(
					onTestFinished,
					undefined,
					false,
					scriptBinary('failing-sbx.mjs', 'console.error("boom");\nprocess.exit(3);\n')
				)
			).report;
			expect(finding(failing, 'version-unreadable').message).toContain(
				'sbx version failed with exit code 3: boom'
			);
		}
	);

	it.concurrent(
		'reports a version other than the pinned one with the install link and stops there',
		async ({ onTestFinished }) => {
			const { report } = await checkWithMock(onTestFinished, 'version:0.50.0,ssh-off,network-deny-all');

			const mismatch = finding(report, 'version-mismatch');
			expect(mismatch.severity).toBe('error');
			expect(mismatch.message).toBe(
				`sbx 0.50.0 found at ${MOCK_SBX_PATH}, but flow-sandbox is validated against sbx 0.51.0, 0.55.0 and 0.57.0 only. ` +
					'Install one of them (v0.51.0: https://github.com/docker/sbx-releases/releases/tag/v0.51.0, v0.55.0: https://github.com/docker/sbx-releases/releases/tag/v0.55.0, v0.57.0: https://github.com/docker/sbx-releases/releases/tag/v0.57.0) or point SBX_PATH / the "binaryPath" option to it.'
			);
			expect(report.ok).toBe(false);
			// Every other command refuses to run on a wrong version: reporting them would only repeat this error.
			expect(report.findings.map(f => f.id)).toEqual(['version-mismatch']);
		}
	);

	it.concurrent(
		'reports an unreachable daemon when sbx diagnose fails, and an unreadable diagnose output',
		async ({ onTestFinished }) => {
			const down = (await checkWithMock(onTestFinished, 'daemon-down')).report;

			expect(down.ok).toBe(false);
			const daemon = finding(down, 'daemon-unreachable');
			expect(daemon.message).toContain('`sbx diagnose` failed, so the sandbox daemon is probably not running');
			expect(daemon.message).toContain('cannot connect to the sandbox daemon');
			expect(daemon.message).toContain('Start it with "sbx daemon start" (or "sbx daemon restart")');
			expect(down.findings.map(f => f.id)).toContain('ssh-setting-unreadable');

			const garbage = (await checkWithMock(onTestFinished, 'diagnose-garbage')).report;
			const unreadable = finding(garbage, 'diagnose-unreadable');
			expect(unreadable.message).toContain('Cannot read `sbx diagnose --json`');
			expect(unreadable.message).toContain('did not print valid JSON: "diagnose: this is not JSON"');
		}
	);
});

describe('SbxPrerequisiteCheck on a given state', () => {
	it('reports the network mode: a warning with the number of allowed hosts for an allow-list, a warning for allow-all, info for deny-all', async () => {
		const state = new StateIntrospection();
		state.ssh = false;

		const restricted = finding(await checkState(state), 'network-mode');
		expect(restricted.severity).toBe('warning');
		expect(restricted.message).toContain('Machine network policy is not deny-all: it allows 195 host entries');
		expect(restricted.message).toContain('github.com and package registries');
		expect(restricted.message).toContain('a deny-all for one sandbox is impossible while a global allow exists');
		expect(restricted.message).toContain('flow-sandbox does not change it');

		state.policy = { mode: 'allow-all', allowedResourceCount: 1, deniedResourceCount: 0 };
		const allowAll = await checkState(state);
		expect(finding(allowAll, 'network-mode').severity).toBe('warning');
		expect(finding(allowAll, 'network-mode').message).toContain('it allows EVERY host');
		expect(allowAll.ok).toBe(true);

		state.policy = { mode: 'deny-all', allowedResourceCount: 0, deniedResourceCount: 0 };
		expect(finding(await checkState(state), 'network-mode').severity).toBe('info');
	});

	it('reports the ssh agent forwarding: an error by default saying how to turn it off or accept it, a warning when accepted, ok when off even if accepted', async () => {
		const state = new StateIntrospection();
		state.policy = { mode: 'deny-all', allowedResourceCount: 0, deniedResourceCount: 0 };

		const enabled = finding(await checkState(state), 'ssh-agent-forwarding-enabled');
		expect(enabled.severity).toBe('error');
		expect(enabled.message).toContain('ssh.agentForwardingEnabled is on (the sbx default)');
		expect(enabled.message).toContain('can list and use the keys of your SSH agent');
		expect(enabled.message).toContain('sbx settings set ssh.agentForwardingEnabled false');
		expect(enabled.message).toContain('sbx daemon restart');
		expect(enabled.message).toContain('acceptSshAgentForwarding: true');
		expect(enabled.message).toContain('flow-sandbox does not change the setting');

		const acceptedReport = await checkState(state, true);
		const accepted = finding(acceptedReport, 'ssh-agent-forwarding-accepted');
		expect(accepted.severity).toBe('warning');
		expect(accepted.message).toContain('accepted by the "acceptSshAgentForwarding" option');
		expect(acceptedReport.ok).toBe(true);

		state.ssh = false;
		expect(finding(await checkState(state, true), 'ssh-agent-forwarding-off').message).toBe(
			'ssh.agentForwardingEnabled is off: sandboxes cannot use your SSH keys.'
		);

		state.ssh = undefined;
		const missing = finding(await checkState(state), 'ssh-setting-missing');
		expect(missing.severity).toBe('error');
		expect(missing.message).toContain(
			'sbx has no setting "ssh.agentForwardingEnabled" (sbx 0.51.0, 0.55.0 and 0.57.0 have it)'
		);
		expect(missing.message).toContain('refresh the fixtures');

		state.ssh = 'yes';
		expect(finding(await checkState(state), 'ssh-setting-unreadable').message).toBe(
			'The sbx setting ssh.agentForwardingEnabled is "yes", expected true or false.'
		);
	});

	it('reports a failing diagnose check with the fix, and skips the network policy read when the daemon or the policy is the problem', async () => {
		const unhealthy = new StateIntrospection();
		unhealthy.ssh = false;
		unhealthy.patchCheck('Daemon', { status: 'fail', message: 'not responding', hint: 'Run: sbx daemon restart' });
		const daemonReport = await checkState(unhealthy);
		const daemon = finding(daemonReport, 'daemon-unreachable');
		expect(daemon.message).toContain(
			'The sandbox daemon is not healthy (sbx diagnose: fail, not responding - Run: sbx daemon restart).'
		);
		expect(daemon.message).toContain('"sbx daemon status" shows its state');
		expect(daemonReport.findings.some(f => f.id === 'network-mode')).toBe(false);
		expect(unhealthy.reads).not.toContain('policy');

		const signedOut = new StateIntrospection();
		signedOut.ssh = false;
		signedOut.patchCheck('Authentication', {
			status: 'fail',
			message: 'not authenticated',
			hint: 'Run: sbx login',
		});
		const signedOutReport = await checkState(signedOut);
		const login = finding(signedOutReport, 'not-signed-in');
		expect(login.severity).toBe('error');
		expect(login.message).toContain(
			'sbx is not signed in to Docker (sbx diagnose: fail, not authenticated - Run: sbx login).'
		);
		expect(login.message).toContain('Run "sbx login" and follow the prompts');
		expect(login.message).toContain('--password-stdin');
		expect(signedOutReport.ok).toBe(false);

		const uninitialized = new StateIntrospection();
		uninitialized.ssh = false;
		uninitialized.patchCheck('Global network policy', {
			status: 'fail',
			message: 'not initialized',
			hint: 'Run: sbx policy init <allow-all|balanced|deny-all>',
		});
		const policyReport = await checkState(uninitialized);
		const policy = finding(policyReport, 'policy-not-initialized');
		expect(policy.severity).toBe('error');
		expect(policy.message).toContain(
			'The machine-wide network policy is not initialized (sbx diagnose: fail, not initialized'
		);
		expect(policy.message).toContain('sbx policy init <allow-all|balanced|deny-all>');
		expect(policy.message).toContain('flow-sandbox never does this for you');
		expect(policyReport.findings.some(f => f.id === 'network-mode')).toBe(false);
		expect(uninitialized.reads).not.toContain('policy');
	});

	it('reports a diagnose without an expected check, naming what it did report', async () => {
		const state = new StateIntrospection();
		state.ssh = false;
		state.diagnose = state.diagnose.filter(check => check.name !== 'Authentication');
		state.policy = { mode: 'deny-all', allowedResourceCount: 0, deniedResourceCount: 0 };

		const missing = finding(await checkState(state), 'diagnose-check-missing');

		expect(missing.severity).toBe('error');
		expect(missing.message).toContain(
			'`sbx diagnose --json` no longer reports a "Authentication" check (found: CLI binary, Binary version'
		);
		expect(missing.message).toContain('refresh the fixtures');
	});
});

describe('SbxPrerequisiteCheck: KVM on a Linux host', () => {
	function hostFacts(platform: NodeJS.Platform, access: DeviceAccess): HostFacts & { asked: string[] } {
		const asked: string[] = [];
		return {
			platform,
			asked,
			deviceAccess: device => {
				asked.push(device);
				return access;
			},
		};
	}

	function checkOn(host: HostFacts): Promise<PrerequisiteReport> {
		return new SbxPrerequisiteCheck(new StateIntrospection(), { acceptSshAgentForwarding: true }, host).run();
	}

	it('reports /dev/kvm missing as an error that names the BIOS, lsmod, kvm-ok and nested virtualization', async () => {
		const host = hostFacts('linux', 'missing');
		const report = await checkOn(host);

		const found = finding(report, 'kvm-device-missing');
		expect(found.severity).toBe('error');
		for (const text of ['/dev/kvm', 'BIOS', 'lsmod | grep kvm', 'kvm-ok', 'nested virtualization']) {
			expect(found.message).toContain(text);
		}
		expect(report.ok).toBe(false);
		expect(host.asked).toEqual(['/dev/kvm']);
	});

	it('reports /dev/kvm that cannot be opened as an error with the group fix and the daemon restart', async () => {
		const report = await checkOn(hostFacts('linux', 'no-access'));

		const found = finding(report, 'kvm-no-access');
		expect(found.severity).toBe('error');
		for (const text of ['sudo usermod -aG kvm $USER', 'newgrp kvm', 'log in again', 'daemon', 'restart']) {
			expect(found.message).toContain(text);
		}
		expect(report.ok).toBe(false);
	});

	it.each([
		['ENOTDIR', 'ENOTDIR: not a directory, access /dev/kvm'],
		['EIO', 'EIO: i/o error'],
	])(
		'reports an unreadable /dev/kvm (%s) as the error kvm-unreadable with the OS code, text and a hint, without throwing',
		async (code, message) => {
			const report = await checkOn(hostFacts('linux', { state: 'unreadable', code, message }));

			expect(report.ok).toBe(false);
			const found = finding(report, 'kvm-unreadable');
			expect(found.severity).toBe('error');
			for (const text of [code, message, '/dev/kvm', 'ls -l /dev/kvm']) {
				expect(found.message).toContain(text);
			}
		}
	);

	it('reports an accessible /dev/kvm as info and keeps the report ok', async () => {
		const report = await checkOn(hostFacts('linux', 'ok'));

		expect(finding(report, 'kvm-ok').severity).toBe('info');
		expect(report.ok).toBe(true);
	});

	it.each(['win32', 'darwin'] as const)(
		'makes no KVM finding and does not look at /dev/kvm on %s',
		async platform => {
			const host = hostFacts(platform, 'missing');
			const report = await checkOn(host);

			expect(report.findings.filter(f => f.id.startsWith('kvm'))).toEqual([]);
			expect(host.asked).toEqual([]);
			expect(report.ok).toBe(true);
		}
	);

	it('still reports the KVM error when sbx itself is missing, so both fixes are shown at once', async () => {
		const state = new StateIntrospection();
		state.readVersion = () => Promise.reject(new SandboxError('binary-missing', 'sbx not found'));
		const report = await new SbxPrerequisiteCheck(
			state,
			{ acceptSshAgentForwarding: true },
			hostFacts('linux', 'missing')
		).run();

		expect(report.findings.map(f => f.id)).toEqual(['kvm-device-missing', 'binary-missing']);
	});
});

// Canned answers of `sbx settings get secret.allowPlaintextHTTP` captured on sbx 0.57.0: none (unset, source default), localhost, all.
describe('SbxPrerequisiteCheck: plaintext HTTP for credentials (sbx 0.56.0 and later)', () => {
	const FIX = 'sbx settings set secret.allowPlaintextHTTP localhost';

	function state(version: string): StateIntrospection {
		const created = new StateIntrospection();
		created.ssh = false;
		created.version = version;
		return created;
	}

	it.each([
		['localhost', 'localhost'],
		['all', 'all'],
	])('accepts %s: an ok finding and a passing report', async (_name, value) => {
		const sbx = state('0.57.0');
		sbx.plaintext = value;

		const report = await checkState(sbx);

		expect(finding(report, 'plaintext-http-secret-allowed')).toEqual({
			id: 'plaintext-http-secret-allowed',
			severity: 'ok',
			message: `secret.allowPlaintextHTTP is "${value}": sbx injects host credentials into the plain-HTTP credential endpoint.`,
		});
		expect(report.ok).toBe(true);
		expect(sbx.reads).toContain('setting-text:secret.allowPlaintextHTTP');
	});

	it('fails on none (the default), saying what is wrong, the fix line, the alternative and the doc link', async () => {
		const sbx = state('0.57.0');
		sbx.plaintext = 'none';

		const report = await checkState(sbx);

		const denied = finding(report, 'plaintext-http-secret-denied');
		expect(denied.severity).toBe('error');
		expect(denied.message).toContain('secret.allowPlaintextHTTP is "none" (the sbx default)');
		expect(denied.message).toContain('credential endpoint of flow-sandbox is plain HTTP');
		expect(denied.message).toContain('only into HTTPS requests unless this setting allows plaintext HTTP');
		expect(denied.message).toContain(`Run "${FIX}"`);
		expect(denied.message).toContain('"all" is also accepted');
		expect(denied.message).toContain('https://docs.docker.com/ai/sandboxes/release-notes/');
		expect(denied.message).toContain('flow-sandbox does not change the setting');
		expect(report.ok).toBe(false);
	});

	it('fails when the value is not none, localhost or all, quoting it', async () => {
		const sbx = state('0.57.0');
		sbx.plaintext = 'maybe';

		const unreadable = finding(await checkState(sbx), 'plaintext-http-secret-unreadable');

		expect(unreadable.severity).toBe('error');
		expect(unreadable.message).toContain('answered "maybe"');
		expect(unreadable.message).toContain(`Run "${FIX}"`);
		expect(unreadable.message).toContain('https://docs.docker.com/ai/sandboxes/release-notes/');
	});

	it('fails when the command fails, with the sbx error and the fix', async () => {
		const sbx = state('0.57.0');
		sbx.plaintext = new SandboxError(
			'command-failed',
			'sbx settings get secret.allowPlaintextHTTP failed with exit code 1: error: setting "secret.allowPlaintextHTTP" is not defined'
		);

		const report = await checkState(sbx);

		const unreadable = finding(report, 'plaintext-http-secret-unreadable');
		expect(unreadable.severity).toBe('error');
		expect(unreadable.message).toContain('Cannot read the sbx setting secret.allowPlaintextHTTP:');
		expect(unreadable.message).toContain('is not defined');
		expect(unreadable.message).toContain(`Run "${FIX}"`);
		expect(report.ok).toBe(false);
	});

	it('is skipped without any finding before 0.56.0: 0.55.0 stays accepted (its credential self-check fails clearly) and 0.51.0 is untouched', async () => {
		for (const version of ['0.51.0', '0.55.0']) {
			const sbx = state(version);
			sbx.plaintext = 'none';

			const report = await checkState(sbx);

			expect(report.findings.filter(f => f.id.startsWith('plaintext-http-secret'))).toEqual([]);
			expect(sbx.reads.some(read => read.startsWith('setting-text'))).toBe(false);
			expect(report.ok).toBe(true);
		}
	});
});

// Observed on Apple silicon (sbx 0.57.0): a flow daemon started over ssh (Background launchd session) gets "unexpected error" for the
// Authentication check, while the same sbx from the graphical (Aqua) session is authenticated. "sbx login" is the wrong advice there.
describe('SbxPrerequisiteCheck: Docker credentials on macOS', () => {
	function darwinHost(session: string | undefined): HostFacts {
		return { platform: 'darwin', deviceAccess: () => 'ok', loginSession: () => session };
	}

	async function checkWith(host: HostFacts): Promise<PrerequisiteReport> {
		const state = new StateIntrospection();
		state.ssh = false;
		state.patchCheck('Authentication', { status: 'warn', message: 'unexpected error', hint: '' });
		return new SbxPrerequisiteCheck(state, { acceptSshAgentForwarding: false }, host).run();
	}

	it('names the Background session and the graphical-session fix instead of "sbx login"', async () => {
		const report = await checkWith(darwinHost('Background'));

		const found = finding(report, 'not-signed-in');
		expect(found.severity).toBe('error');
		expect(found.message).toContain('"Background" launchd session');
		expect(found.message).toContain('graphical "Aqua" session');
		expect(found.message).toContain('unexpected error');
		expect(found.message).not.toContain('sbx login" and follow');
		expect(report.ok).toBe(false);
	});

	// undefined: launchctl could not be read, so nothing is claimed about the session.
	it.each(['Aqua', undefined])('keeps the sbx login advice when the session is %s', async session => {
		const found = finding(await checkWith(darwinHost(session)), 'not-signed-in');

		expect(found.message).toContain('Run "sbx login" and follow the prompts');
		expect(found.message).not.toContain('launchd session');
	});
});
