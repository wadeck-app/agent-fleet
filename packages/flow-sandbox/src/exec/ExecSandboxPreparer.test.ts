import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { AwsProcessCredentials } from '../AwsCredentialExporter';
import { FakeClock } from '../FakeClock';
import { FakeSandboxRuntime } from '../FakeSandboxRuntime';
import { HostCredentialEndpoint } from '../HostCredentialEndpoint';
import { ProfileAliases } from '../ProfileAliases';
import { RunMounts } from '../RunMounts';
import { RecordingSandboxLog } from '../testing/RecordingSandboxLog';
import { ExecSandboxPreparer } from './ExecSandboxPreparer';

const DOCUMENT: AwsProcessCredentials = { Version: 1, AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'example-secret' };
const SANDBOX = 'flow-sbx-x1-run1';

let root: string;
let runtime: FakeSandboxRuntime;
let endpoint: HostCredentialEndpoint;
let log: RecordingSandboxLog;
let mounts: RunMounts;

beforeEach(async () => {
	root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-exec-preparer-')));
	for (const directory of ['ws', 'ws.meta', 'secrets']) fs.mkdirSync(path.join(root, directory));
	log = new RecordingSandboxLog();
	runtime = new FakeSandboxRuntime({
		clock: new FakeClock(Date.UTC(2026, 9, 27)),
		// The substitution check (curl /ping in the VM) succeeds; every other command succeeds silently.
		execHandler: request => ({
			exitCode: 0,
			stdout: request.command.some(part => part.includes('/ping')) ? '204' : '',
			stderr: '',
		}),
	});
	await runtime.create({
		name: SANDBOX,
		agent: 'claude',
		mounts: [{ hostPath: path.join(root, 'ws') }, { hostPath: path.join(root, 'ws.meta') }],
		cpus: 2,
		memory: '2g',
	});
	endpoint = new HostCredentialEndpoint({
		source: { export: () => Promise.resolve(DOCUMENT) },
		profiles: { claude: 'host-profile', codex: 'host-codex', opencode: 'host-opencode' },
		log,
		wallClock: () => new Date(),
	});
	await endpoint.start();
	mounts = new RunMounts({
		workspaceDir: path.join(root, 'ws'),
		workspaceMetaDir: path.join(root, 'ws.meta'),
		platform: process.platform,
		log,
	});
});

afterEach(async () => {
	await endpoint.stop();
	fs.rmSync(root, { recursive: true, force: true });
});

const ALL_TOOLS = ProfileAliases.parse(['claude=host-profile', 'codex=host-codex', 'opencode=host-opencode']);

function preparer(
	modelEnvironment: Record<string, string> = {},
	profiles: ProfileAliases = ALL_TOOLS
): ExecSandboxPreparer {
	return new ExecSandboxPreparer({
		runtime,
		endpoint,
		log,
		platform: process.platform,
		secretsDirectory: path.join(root, 'secrets'),
		profiles,
		region: 'us-east-1',
		modelEnvironment,
	});
}

/** Mounts whose second (meta) mount is missing: the step after the credential access throws. */
function mountsWithoutMeta(): RunMounts {
	return Object.create(mounts, {
		metaMount: {
			value: () => {
				throw new Error('RunMounts must have two mounts');
			},
		},
	}) as RunMounts;
}

describe('ExecSandboxPreparer for codex and opencode (plain prompt steps)', () => {
	const bedrock = 'bedrock-runtime.us-east-1.amazonaws.com:443';
	const mantle = 'bedrock-mantle.us-east-1.api.aws:443';

	it('prepares for codex: the Bedrock hosts of codex, CODEX_HOME on the .meta mount with a config that selects the Bedrock provider, no claude variable', async () => {
		const prepared = await preparer({ ANTHROPIC_DEFAULT_SONNET_MODEL: 'sonnet-x' }).prepare(
			SANDBOX,
			mounts,
			'codex'
		);

		expect([...runtime.state(SANDBOX).networkRules].sort()).toEqual(
			[`localhost:${endpoint.port}`, bedrock, mantle].sort()
		);
		const env = prepared.envFor('model', 'codex');
		expect(env['CODEX_HOME']).toMatch(/sessions\/codex$/);
		expect(env['AWS_CONFIG_FILE']).toBe('/home/agent/.flow-credentials/aws-config');
		expect(Object.keys(env).filter(name => /^CLAUDE|^ANTHROPIC/.test(name))).toEqual([]);
		const config = fs.readFileSync(path.join(root, 'ws.meta', 'sessions', 'codex', 'config.toml'), 'utf8');
		expect(config).toContain('model_provider = "amazon-bedrock"');
		expect(config).toMatch(
			/\[model_providers\.amazon-bedrock\.aws\][\s\S]*profile = "codex"[\s\S]*region = "us-east-1"/
		);
		expect(config).toMatch(/\[features\][\s\S]*plugins = false/);
		expect(JSON.stringify(env)).not.toMatch(/ASIAEXAMPLE|example-secret/);
	});

	it('prepares for opencode: the Bedrock host, the AWS profile and the data store on the .meta mount, no claude variable', async () => {
		const prepared = await preparer().prepare(SANDBOX, mounts, 'opencode');

		expect([...runtime.state(SANDBOX).networkRules].sort()).toEqual([`localhost:${endpoint.port}`, bedrock].sort());
		const env = prepared.envFor('model', 'opencode');
		expect(env).toMatchObject({ AWS_PROFILE: 'opencode', AWS_REGION: 'us-east-1' });
		expect(env['XDG_DATA_HOME']).toMatch(/sessions\/opencode$/);
		expect(fs.existsSync(path.join(root, 'ws.meta', 'sessions', 'opencode'))).toBe(true);
		expect(Object.keys(env).filter(name => /^CLAUDE|^ANTHROPIC/.test(name))).toEqual([]);
	});

	it('adds only the hosts a later tool needs (no duplicate rule), once, and never widens a script step', async () => {
		const prepared = await preparer().prepare(SANDBOX, mounts);
		const rulesBefore = runtime.callsTo('allowNetwork').length;

		await prepared.ensureTool('codex');
		await prepared.ensureTool('codex');

		const added = runtime.callsTo('allowNetwork').slice(rulesBefore);
		expect(added).toHaveLength(1);
		expect((added[0]?.request as { resources: string[] }).resources).toEqual([mantle]);
		expect(prepared.envFor('script', undefined)).toEqual({});
		expect(prepared.envFor('model', 'codex')['CODEX_HOME']).toMatch(/sessions\/codex$/);
	});

	it('refuses the environment of a tool that was not ensured, instead of returning an empty one', async () => {
		const prepared = await preparer().prepare(SANDBOX, mounts);

		expect(() => prepared.envFor('model', 'opencode')).toThrow(/opencode[\s\S]*ensureTool/);
	});
});

describe('ExecSandboxPreparer', () => {
	it('opens only the credential endpoint and the Bedrock host for this sandbox (no bridge port)', async () => {
		await preparer().prepare(SANDBOX, mounts);
		const rules = [...runtime.state(SANDBOX).networkRules];
		expect(rules.sort()).toEqual(
			[`localhost:${endpoint.port}`, 'bedrock-runtime.us-east-1.amazonaws.com:443'].sort()
		);
	});

	it('gives model steps the Bedrock environment and the session store on the .meta mount, script steps nothing', async () => {
		const prepared = await preparer({ ANTHROPIC_DEFAULT_SONNET_MODEL: 'sonnet-x' }).prepare(SANDBOX, mounts);
		const model = prepared.envFor('model', 'claude');
		expect(model).toMatchObject({
			AWS_PROFILE: 'claude',
			AWS_REGION: 'us-east-1',
			CLAUDE_CODE_USE_BEDROCK: '1',
			ANTHROPIC_DEFAULT_SONNET_MODEL: 'sonnet-x',
		});
		expect(model['CLAUDE_CONFIG_DIR']).toMatch(/sessions\/claude$/);
		expect(model['AWS_CONFIG_FILE']).toBe('/home/agent/.flow-credentials/aws-config');
		expect(prepared.envFor('script', undefined)).toEqual({});
		// No AWS key material in what the VM is given.
		expect(JSON.stringify(model)).not.toMatch(/ASIAEXAMPLE|example-secret/);
		// The bridge variables of the relay variant do not exist here.
		expect(Object.keys(model).some(name => name.startsWith('FLOW_BRIDGE'))).toBe(false);
	});

	it('writes no settings.json and no renew script without a renewer', async () => {
		await preparer().prepare(SANDBOX, mounts);

		expect(fs.existsSync(path.join(root, 'ws.meta', 'sessions', 'claude', 'settings.json'))).toBe(false);
		const written = runtime.callsTo('exec').map(call => JSON.stringify(call.request));
		expect(written.some(text => text.includes('renew-auth.sh'))).toBe(false);
	});

	describe('with a renewer configured', () => {
		const settingsFile = (): string => path.join(root, 'ws.meta', 'sessions', 'claude', 'settings.json');

		beforeEach(async () => {
			await endpoint.stop();
			endpoint = new HostCredentialEndpoint({
				source: { export: () => Promise.resolve(DOCUMENT) },
				renewer: { renew: () => Promise.resolve(undefined) },
				profiles: { claude: 'host-profile', codex: 'host-codex', opencode: 'host-opencode' },
				log,
				wallClock: () => new Date(),
			});
			await endpoint.start();
		});

		it('installs the renew script and creates settings.json with awsAuthRefresh for the claude alias', async () => {
			await preparer().prepare(SANDBOX, mounts);

			expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({
				awsAuthRefresh: '/home/agent/.flow-credentials/renew-auth.sh claude',
			});
			const written = runtime.callsTo('exec').map(call => JSON.stringify(call.request));
			expect(written.some(text => text.includes('renew-auth.sh'))).toBe(true);
		});

		it('merges into an existing settings.json of the session store without clobbering its keys', async () => {
			fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
			fs.writeFileSync(settingsFile(), JSON.stringify({ model: 'x', env: { A: '1' } }));

			await preparer().prepare(SANDBOX, mounts);

			expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({
				model: 'x',
				env: { A: '1' },
				awsAuthRefresh: '/home/agent/.flow-credentials/renew-auth.sh claude',
			});
		});

		it('warns and keeps an awsAuthRefresh the operator already set', async () => {
			fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
			fs.writeFileSync(settingsFile(), JSON.stringify({ awsAuthRefresh: 'my-login' }));

			await preparer().prepare(SANDBOX, mounts);

			expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({ awsAuthRefresh: 'my-login' });
			expect(log.text()).toContain('already sets awsAuthRefresh to another command');
		});

		it('writes no claude settings for a codex first tool', async () => {
			await preparer().prepare(SANDBOX, mounts, 'codex');

			expect(fs.existsSync(settingsFile())).toBe(false);
		});
	});

	it('does not copy the proxy variables (sbx exec keeps the sandbox environment)', async () => {
		const prepared = await preparer().prepare(SANDBOX, mounts);
		expect(Object.keys(prepared.envFor('model', 'claude')).some(name => /proxy/i.test(name))).toBe(false);
	});

	it('rolls the credential access back when preparing fails after it was attached, so a retry works', async () => {
		await expect(preparer().prepare(SANDBOX, mountsWithoutMeta())).rejects.toThrow(
			'RunMounts must have two mounts'
		);

		expect(runtime.state(SANDBOX).networkRules.size).toBe(0);
		expect([...runtime.state(SANDBOX).secrets.values()]).toEqual([]);
		await expect(preparer().prepare(SANDBOX, mounts)).resolves.toBeDefined();
	});

	it('detach removes the credential access', async () => {
		const prepared = await preparer().prepare(SANDBOX, mounts);
		await prepared.detach();
		expect(runtime.state(SANDBOX).networkRules.has('bedrock-runtime.us-east-1.amazonaws.com:443')).toBe(false);
	});
});

describe('ExecSandboxPreparer with one alias per tool', () => {
	const claudeOnly = ProfileAliases.parse(['claude=host-profile']);
	const codexOnly = ProfileAliases.parse(['codex=host-codex']);

	function allCalls(): string {
		return JSON.stringify(runtime.callsTo('exec').map(call => call.request));
	}

	it('exposes every alias in the VM config of ONE credential access and gives each tool its own alias', async () => {
		const prepared = await preparer().prepare(SANDBOX, mounts);
		await prepared.ensureTool('codex');
		await prepared.ensureTool('opencode');

		const written = allCalls();
		expect(written).toContain('[profile claude]');
		expect(written).toContain('[profile codex]');
		expect(written).toContain('[profile opencode]');
		expect(prepared.envFor('model', 'claude')['AWS_PROFILE']).toBe('claude');
		expect(prepared.envFor('model', 'opencode')['AWS_PROFILE']).toBe('opencode');
		// Never the host profile names, never a credential.
		expect(written).not.toMatch(/host-profile|host-codex|host-opencode/);
		expect(JSON.stringify(prepared.envFor('model', 'codex'))).not.toMatch(/host-codex|ASIAEXAMPLE|example-secret/);
		expect(fs.readFileSync(path.join(root, 'ws.meta', 'sessions', 'codex', 'config.toml'), 'utf8')).toContain(
			'profile = "codex"'
		);
	});

	it('refuses a codex step on a claude-only source with the fix, before any network rule is added, and does not use the claude alias', async () => {
		const prepared = await preparer({}, claudeOnly).prepare(SANDBOX, mounts);
		const rulesBefore = runtime.callsTo('allowNetwork').length;

		await expect(prepared.ensureTool('codex')).rejects.toThrow(
			'codex step but no codex alias: add codex=<profile> to the profiles option of this source'
		);

		expect(runtime.callsTo('allowNetwork')).toHaveLength(rulesBefore);
		expect(() => prepared.envFor('model', 'codex')).toThrow(/not prepared for codex/);
		expect(fs.existsSync(path.join(root, 'ws.meta', 'sessions', 'codex', 'config.toml'))).toBe(false);
	});

	it('requireAlias refuses a tool without an alias before anything is touched, and accepts one that has it or a script', () => {
		expect(() => preparer({}, claudeOnly).requireAlias('codex')).toThrow(
			'codex step but no codex alias: add codex=<profile> to the profiles option of this source'
		);
		expect(() => preparer({}, claudeOnly).requireAlias('claude')).not.toThrow();
		expect(() => preparer({}, codexOnly).requireAlias(undefined)).not.toThrow();
		expect(runtime.callsTo('exec')).toHaveLength(0);
	});

	it('refuses to prepare for a first tool without an alias, leaving nothing attached', async () => {
		await expect(preparer({}, claudeOnly).prepare(SANDBOX, mounts, 'opencode')).rejects.toThrow(
			'opencode step but no opencode alias'
		);

		expect(runtime.state(SANDBOX).networkRules.size).toBe(0);
		expect([...runtime.state(SANDBOX).secrets.values()]).toEqual([]);
	});

	it('prepares a script-first sandbox for the first tool that has an alias, not for claude', async () => {
		const prepared = await preparer({}, codexOnly).prepare(SANDBOX, mounts);

		expect(runtime.state(SANDBOX).networkRules.has('bedrock-mantle.us-east-1.api.aws:443')).toBe(true);
		expect(fs.existsSync(path.join(root, 'ws.meta', 'sessions', 'claude'))).toBe(false);
		expect(prepared.envFor('model', 'codex')['CODEX_HOME']).toMatch(/sessions\/codex$/);
	});
});
