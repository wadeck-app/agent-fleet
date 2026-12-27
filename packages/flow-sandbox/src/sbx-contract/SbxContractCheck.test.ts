import * as http from 'node:http';
import { describe, expect, it } from 'vitest';

import { CREDENTIAL_TOKEN_VARIABLE } from '../credentials/CredentialProcessScript';
import { EchoOracle } from './EchoOracle';
import { SandboxError } from '../common/SandboxError';
import type { ExecRequest, ExecResult, SecretRemoveRequest, SecretRequest } from '../SandboxRuntime';
import { type ContractCheckResult, type ContractSbx, SbxContractCheck } from './SbxContractCheck';

const SECRET = 'CONTRACT-REAL-SECRET-0123456789';

type Behaviour = 'substitute' | 'forward-placeholder' | 'no-request';

/** A scripted sbx: records calls, and its `exec` of curl plays the VM (the request really reaches the oracle on loopback). */
class FakeContractSbx implements ContractSbx {
	readonly calls: string[] = [];
	secretsLeft: string[] = [];
	headerRetried = false;
	setting = 'localhost';
	version = '0.57.0';
	createError: Error | undefined;
	removeError: Error | undefined;
	curlExitCode = 0;
	placeholder = '';
	constructor(
		private readonly behaviour: Behaviour,
		private readonly oracle: EchoOracle
	) {}

	readVersion() {
		this.calls.push('readVersion');
		return Promise.resolve({ version: this.version, commit: undefined, binaryPath: 'sbx' });
	}
	readSettingText(key: string) {
		this.calls.push(`readSettingText ${key}`);
		return Promise.resolve(this.setting);
	}
	create(request: { name: string }) {
		this.calls.push(`create ${request.name}`);
		return this.createError === undefined ? Promise.resolve() : Promise.reject(this.createError);
	}
	allowNetwork(request: { sandbox: string; resources: readonly string[] }) {
		this.calls.push(`allowNetwork ${request.resources.join(',')}`);
		return Promise.resolve();
	}
	setSecret(request: SecretRequest) {
		this.calls.push(`setSecret ${request.hosts.join(',')} header=${request.header}`);
		this.placeholder = request.placeholder;
		this.secretsLeft.push(request.sandbox);
		return Promise.resolve();
	}
	removeSecret(request: SecretRemoveRequest) {
		this.calls.push('removeSecret');
		this.secretsLeft = this.secretsLeft.filter(name => name !== request.sandbox);
		return Promise.resolve();
	}
	remove(name: string) {
		this.calls.push(`remove ${name}`);
		return this.removeError === undefined ? Promise.resolve() : Promise.reject(this.removeError);
	}
	async exec(request: ExecRequest): Promise<ExecResult> {
		const isCurl = request.command.includes('curl') || request.command.join(' ').includes('curl');
		this.calls.push(isCurl ? 'exec curl' : 'exec start');
		if (!isCurl || this.behaviour === 'no-request') {
			return { exitCode: isCurl ? this.curlExitCode : 0, stdout: '', stderr: isCurl ? 'curl: (7) refused' : '' };
		}
		const token = request.env?.[CREDENTIAL_TOKEN_VARIABLE];
		expect(token, 'the VM request must carry the placeholder in the credential variable').toBe(this.placeholder);
		const sent = this.behaviour === 'substitute' ? SECRET : (token ?? '');
		await new Promise<void>((resolve, reject) => {
			http.get(
				{ host: '127.0.0.1', port: this.oracle.port, headers: { authorization: `Bearer ${sent}` } },
				response => {
					response.resume();
					resolve();
				}
			).on('error', reject);
		});
		return { exitCode: 0, stdout: '', stderr: '' };
	}
}

async function run(
	behaviour: Behaviour,
	configure: (sbx: FakeContractSbx) => void = () => undefined,
	secretList?: (sbx: FakeContractSbx) => string
): Promise<{ results: ContractCheckResult[]; sbx: FakeContractSbx; lines: string[] }> {
	const oracle = new EchoOracle();
	await oracle.start();
	try {
		const sbx = new FakeContractSbx(behaviour, oracle);
		configure(sbx);
		const lines: string[] = [];
		const check = new SbxContractCheck({
			sbx,
			oracle,
			secretList: () =>
				Promise.resolve(
					secretList?.(sbx) ??
						sbx.secretsLeft
							.map(
								name =>
									`${name}  localhost  ${sbx.placeholder}  ${sbx.headerRetried ? '' : 'Authorization'}`
							)
							.join('\n')
				),
			headerWasRetried: () => sbx.headerRetried,
			image: 'flow-sandbox:test',
			mounts: [{ hostPath: '/ws' }, { hostPath: '/meta' }],
			secret: { value: SECRET, valueCommand: 'cat secret' },
			settleMs: 0,
			log: line => lines.push(line),
		});
		return { results: await check.run(), sbx, lines };
	} finally {
		await oracle.stop();
	}
}

const names = (results: ContractCheckResult[]): string[] => results.map(result => result.name);

describe('SbxContractCheck', () => {
	it('passes every check, in order, when the oracle sees the real secret, and registers like the plugin does', async () => {
		const { results, sbx, lines } = await run('substitute');
		expect(results.filter(result => !result.ok)).toEqual([]);
		expect(names(results)).toEqual(SbxContractCheck.CHECK_NAMES);
		expect(sbx.calls.map(call => call.split(' ')[0])).toEqual([
			'readVersion',
			'readSettingText',
			'create',
			'allowNetwork',
			'exec',
			'setSecret',
			'exec',
			'removeSecret',
			'remove',
		]);
		expect(sbx.calls).toContain('setSecret localhost,host.docker.internal header=Authorization');
		expect(lines.filter(line => line.startsWith('PASS'))).toHaveLength(results.length);
		expect(SbxContractCheck.summarize(results)).toEqual({
			ok: true,
			line: `PASS sbx contract: ${results.length} checks`,
		});
	});

	it('FAILS with the placeholder named when the proxy forwards it unchanged (the sbx 0.55.0 behaviour)', async () => {
		const { results, lines } = await run('forward-placeholder');
		const failed = results.filter(result => !result.ok);
		expect(failed.map(result => result.name)).toEqual([SbxContractCheck.SUBSTITUTION_CHECK]);
		expect(failed[0]?.detail).toMatch(/placeholder unchanged/);
		expect(failed[0]?.detail).not.toContain(SECRET);
		expect(lines.some(line => line.startsWith('FAIL') && line.includes(SbxContractCheck.SUBSTITUTION_CHECK))).toBe(
			true
		);
		const summary = SbxContractCheck.summarize(results);
		expect(summary.ok).toBe(false);
		expect(summary.line).toContain('1 of');
	});

	it('FAILS with the curl error when no request reached the server', async () => {
		const { results } = await run('no-request', sbx => (sbx.curlExitCode = 7));
		const failed = results.find(result => result.name === SbxContractCheck.SUBSTITUTION_CHECK);
		expect(failed?.ok).toBe(false);
		expect(failed?.detail).toContain('no request reached the server');
		expect(failed?.detail).toContain('curl exit code 7');
		expect(failed?.detail).toContain('network rule');
	});

	it('says on a failure that the sbx is documented not to substitute (0.55.0) instead of leaving a bare failure', async () => {
		const { results } = await run('forward-placeholder', sbx => (sbx.version = '0.55.0'));
		expect(results.find(result => result.name === SbxContractCheck.SUBSTITUTION_CHECK)?.detail).toContain(
			'plain HTTP is not substituted on this sbx (documented)'
		);
	});

	it('skips the setting on sbx before 0.56.0 and reads it from 0.56.0', async () => {
		const old = await run('substitute', sbx => (sbx.version = '0.51.0'));
		expect(old.sbx.calls.some(call => call.startsWith('readSettingText'))).toBe(false);
		expect(old.results.find(result => result.name === SbxContractCheck.SETTING_CHECK)).toMatchObject({
			ok: true,
			skipped: true,
		});
		const current = await run('substitute');
		expect(current.sbx.calls).toContain('readSettingText secret.allowPlaintextHTTP');
	});

	it.each(['none', 'weird'])('fails the setting "%s" with the fix line, and still runs the oracle', async setting => {
		const { results } = await run('forward-placeholder', sbx => (sbx.setting = setting));
		const check = results.find(result => result.name === SbxContractCheck.SETTING_CHECK);
		expect(check?.ok).toBe(false);
		expect(check?.detail).toContain(`"${setting}"`);
		expect(check?.detail).toContain('sbx settings set secret.allowPlaintextHTTP localhost');
		expect(names(results)).toContain(SbxContractCheck.SUBSTITUTION_CHECK);
	});

	it('stops at a version that is not validated, naming the validated ones, and creates nothing', async () => {
		const { results, sbx } = await run('substitute', s => (s.version = '0.58.0'));
		expect(results).toHaveLength(1);
		expect(results[0]?.ok).toBe(false);
		expect(results[0]?.detail).toContain('0.58.0');
		expect(results[0]?.detail).toContain('0.51.0, 0.55.0 and 0.57.0');
		expect(sbx.calls).toEqual(['readVersion']);
	});

	it('stops after a failed create, reports it, and still cleans up (no secret was set, nothing to leave)', async () => {
		const { results, sbx } = await run('substitute', s => {
			s.createError = new SandboxError('command-failed', 'sbx create failed: no such image');
		});
		const failed = results.filter(result => !result.ok);
		expect(failed[0]?.name).toBe(SbxContractCheck.CREATE_CHECK);
		expect(failed[0]?.detail).toContain('no such image');
		expect(failed[0]?.detail).toContain('flow-sandbox:test');
		expect(sbx.calls.some(call => call.startsWith('allowNetwork'))).toBe(false);
		expect(sbx.calls.some(call => call.startsWith('remove '))).toBe(true);
		expect(sbx.calls).not.toContain('removeSecret');
	});

	it('reports which registration path was used, and requires the header column only on the --header path', async () => {
		const retried = await run('substitute', s => (s.headerRetried = true));
		const registration = retried.results.find(result => result.name === SbxContractCheck.REGISTRATION_CHECK);
		expect(registration).toMatchObject({ ok: true });
		expect(registration?.detail).toContain('without --header');
		expect(retried.results.find(r => r.name === SbxContractCheck.LISTING_CHECK)?.ok).toBe(true);

		const withHeader = await run(
			'substitute',
			undefined,
			s => `${s.secretsLeft.join('')} localhost ${s.placeholder}`
		);
		expect(withHeader.results.find(r => r.name === SbxContractCheck.REGISTRATION_CHECK)?.detail).toContain(
			'with --header'
		);
		const listing = withHeader.results.find(r => r.name === SbxContractCheck.LISTING_CHECK);
		expect(listing?.ok).toBe(false);
		expect(listing?.detail).toContain('Authorization');
	});

	it('fails the orphan check when the secret of the removed sandbox is still listed, naming the fix', async () => {
		const { results } = await run(
			'substitute',
			undefined,
			s => `${s.calls.find(call => call.startsWith('create '))?.slice(7)} localhost Authorization`
		);
		const orphan = results.at(-1);
		expect(orphan?.name).toBe(SbxContractCheck.ORPHAN_CHECK);
		expect(orphan?.ok).toBe(false);
		expect(orphan?.detail).toContain('sbx secret rm');
	});

	it('reports a failing removal instead of hiding it', async () => {
		const { results } = await run(
			'substitute',
			s => (s.removeError = new SandboxError('command-failed', 'rm blew up'))
		);
		const orphan = results.at(-1);
		expect(orphan?.ok).toBe(false);
		expect(orphan?.detail).toContain('rm blew up');
	});
});

describe('SbxContractCheck.plaintextSubstitutionExpected', () => {
	it.each([
		['0.51.0', 'n/a', true],
		['0.55.0', 'n/a', false],
		['0.56.0', 'none', false],
		['0.57.0', 'none', false],
		['0.57.0', 'localhost', true],
		['0.57.0', 'all', true],
	])('sbx %s with the setting %s expects substitution: %s', (version, setting, expected) => {
		expect(SbxContractCheck.plaintextSubstitutionExpected(version, setting)).toBe(expected);
	});
});

describe('SbxContractCheck.parseImage', () => {
	it('takes --image, then CONTRACT_IMAGE, then the default, and refuses a flag without a value', () => {
		expect(SbxContractCheck.parseImage(['--image', 'a:b'], { CONTRACT_IMAGE: 'c:d' })).toBe('a:b');
		expect(SbxContractCheck.parseImage([], { CONTRACT_IMAGE: 'c:d' })).toBe('c:d');
		expect(SbxContractCheck.parseImage([], {})).toBe('flow-sandbox:m9');
		expect(() => SbxContractCheck.parseImage(['--image'], {})).toThrow('--image needs a value');
		expect(() => SbxContractCheck.parseImage(['--image', '--other'], {})).toThrow('--image needs a value');
	});
});
