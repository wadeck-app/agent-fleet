import { describe, expect, it } from 'vitest';

import { SbxOutputParser } from '../sbx/SbxOutputParser';
import { SbxFixtures } from '../testing/sbx-support/SbxFixtures';

// sbx 0.55.0 captured on the Linux box (Ubuntu 26.04): the same parser must read it, since 0.55.0 is in SUPPORTED_SBX_VERSIONS.
const parser = new SbxOutputParser();
const fixtures = new SbxFixtures('0.55.0');

describe('SbxOutputParser on the sbx 0.55.0 fixtures', () => {
	it('reads the version line, which now ends with a build number', () => {
		expect(parser.parseVersion(fixtures.stdout('version'))).toEqual({
			version: '0.55.0',
			commit: '4e3a1998da25c1634f14e4c6ddc6ccefc9904449',
		});
	});

	it('reads the populated list', () => {
		const raw = fixtures.json('ls-json') as Record<string, unknown>[];
		expect(raw.length, 'the 0.55.0 ls-json fixture must be populated').toBeGreaterThan(0);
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

	it('reads the policy and the settings, ssh agent forwarding setting included', () => {
		const policy = parser.parseNetworkPolicy(fixtures.stdout('policy-ls-json'));
		expect(policy.allowedResourceCount).toBeGreaterThan(0);
		const settings = parser.parseSettings(fixtures.stdout('settings-ls-json'));
		expect(settings.has('ssh.agentForwardingEnabled')).toBe(true);
	});
});
