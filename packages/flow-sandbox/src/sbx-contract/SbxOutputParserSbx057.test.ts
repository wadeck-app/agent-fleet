import { describe, expect, it } from 'vitest';

import { SandboxError } from '../common/SandboxError';
import { SbxOutputParser } from '../sbx/SbxOutputParser';
import { SbxFixtures } from '../testing/sbx-support/SbxFixtures';

// sbx 0.57.0 captured on the Linux box (Ubuntu 26.04, 2026-12-22): the same parser must read it, since 0.57.0 is in SUPPORTED_SBX_VERSIONS.
const parser = new SbxOutputParser();
const fixtures = new SbxFixtures('0.57.0');

describe('SbxOutputParser on the sbx 0.57.0 fixtures', () => {
	it('reads the version line "sbx version vX <commit> (build N)"', () => {
		expect(parser.parseVersion(fixtures.stdout('version'))).toEqual({
			version: '0.57.0',
			commit: '9d19048e5ee8fb0caeefbb564ec858260a6ce6dc',
		});
	});

	it('reads the populated list', () => {
		const raw = fixtures.json('ls-json') as Record<string, unknown>[];
		expect(raw.length, 'the 0.57.0 ls-json fixture must be populated').toBeGreaterThan(0);
		const list = parser.parseList(fixtures.stdout('ls-json'));
		expect(list.map(entry => entry.name)).toEqual(raw.map(entry => entry.name));
		expect(list.every(entry => entry.workspaces.length > 0)).toBe(true);
	});

	it('reads the diagnose report of a Linux host (kvm, authenticated)', () => {
		const report = parser.parseDiagnose(fixtures.stdout('diagnose-json'));
		expect(report.checks.length).toBeGreaterThan(0);
		expect(report.checks.find(check => check.name === 'Authentication')?.status).toBe('pass');
		expect(report.checks.find(check => check.name === 'Virtualization')?.detail).toContain('/dev/kvm');
	});

	it('reads the policy and the settings, ssh agent forwarding and the plaintext HTTP setting included', () => {
		const policy = parser.parseNetworkPolicy(fixtures.stdout('policy-ls-json'));
		expect(policy.allowedResourceCount).toBeGreaterThan(0);
		const settings = parser.parseSettings(fixtures.stdout('settings-ls-json'));
		expect(settings.has('ssh.agentForwardingEnabled')).toBe(true);
		expect(settings.has('secret.allowPlaintextHTTP')).toBe(true);
	});
});

// The texts below are the stdout of `sbx settings get secret.allowPlaintextHTTP` on 0.57.0 (raw capture, exit 0): the bare value and a newline.
describe('SbxOutputParser.parseSettingText (sbx settings get KEY)', () => {
	it('reads the bare value of the three states captured on 0.57.0', () => {
		expect(parser.parseSettingText('secret.allowPlaintextHTTP', 'none\n')).toBe('none');
		expect(parser.parseSettingText('secret.allowPlaintextHTTP', 'localhost\n')).toBe('localhost');
		expect(parser.parseSettingText('secret.allowPlaintextHTTP', 'all\n')).toBe('all');
	});

	it.each([
		['empty', ''],
		['blank', '\n'],
		['several lines', 'localhost\nall\n'],
	])('refuses an unparsable output (%s) naming the command and the output', (_name, output) => {
		const error = (() => {
			try {
				parser.parseSettingText('secret.allowPlaintextHTTP', output);
			} catch (caught) {
				return caught as SandboxError;
			}
			throw new Error('expected parseSettingText to throw');
		})();
		expect(error.kind).toBe('output-unparsable');
		expect(error.message).toContain('sbx settings get secret.allowPlaintextHTTP');
	});
});
