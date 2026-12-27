import { randomBytes } from 'node:crypto';
import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import { CredentialPlaceholder } from '../credentials/CredentialPlaceholder';
import { CREDENTIAL_TOKEN_VARIABLE } from '../credentials/CredentialProcessScript';
import type { EchoOracle } from './EchoOracle';
import { describeSupportedSbxVersions, isSbxVersionAtLeast, isSupportedSbxVersion } from '../sbx/PinnedSbxVersion';
import { SandboxError } from '../common/SandboxError';
import type { SbxCliRuntime } from '../sbx/SbxCliRuntime';

/** The part of SbxCliRuntime the contract check drives: the same calls the plugin makes to prepare a credential. */
export type ContractSbx = Pick<
	SbxCliRuntime,
	'readVersion' | 'readSettingText' | 'create' | 'allowNetwork' | 'exec' | 'setSecret' | 'removeSecret' | 'remove'
>;

export interface ContractCheckResult {
	name: string;
	ok: boolean;
	detail: string;
	/** True when the check does not apply to this sbx version (counts as passed). */
	skipped?: boolean;
}

export interface SbxContractCheckOptions {
	sbx: ContractSbx;
	/** Started by the caller (its port is used in the network rule), stopped by the caller. */
	oracle: EchoOracle;
	/** Text of `sbx secret ls`. */
	secretList: () => Promise<string>;
	/** True once the registration fell back to "no --header" (SbxCliRuntime.setSecret logs it). */
	headerWasRetried: () => boolean;
	image: string;
	mounts: readonly { hostPath: string; readOnly?: boolean }[];
	secret: { value: string; valueCommand: string };
	/** Pause between the registration and the request: the proxy may need seconds to pick up a secret. Default 3000. */
	settleMs?: number;
	log?: (line: string) => void;
}

const PLAINTEXT_SETTING = 'secret.allowPlaintextHTTP';
const SETTING_FIX = `sbx settings set ${PLAINTEXT_SETTING} localhost`;
const DEFAULT_IMAGE = 'flow-sandbox:m9';

/**
 * The sbx features flow-sandbox relies on, checked against the REAL sbx so that a new version cannot change them unnoticed
 * (sbx 0.55.0 silently stopped substituting secrets over plain HTTP). Every check names the feature and never assumes a pass.
 * The last one is an independent oracle: an echo server that logs what the VM's request really delivers.
 * Run by scripts/live/SbxContractCheck.mjs; unit tested with a scripted sbx.
 */
export class SbxContractCheck {
	static readonly VERSION_CHECK = 'sbx version is validated';
	static readonly SETTING_CHECK = `${PLAINTEXT_SETTING} lets plain-HTTP substitution through`;
	static readonly CREATE_CHECK = 'sbx create with a template and two mounts';
	static readonly RULE_CHECK = 'sbx policy allow network --sandbox';
	static readonly START_CHECK = 'sbx exec starts the VM';
	static readonly REGISTRATION_CHECK = 'sbx secret set-custom registers the wrapper secret';
	static readonly LISTING_CHECK = 'sbx secret ls lists the secret';
	static readonly SUBSTITUTION_CHECK = 'the real secret reaches a plain-HTTP server in place of the placeholder';
	static readonly ORPHAN_CHECK = 'no secret of the sandbox left after cleanup';
	/** The checks of a run that gets to the end, in order. */
	static readonly CHECK_NAMES: readonly string[] = [
		SbxContractCheck.VERSION_CHECK,
		SbxContractCheck.SETTING_CHECK,
		SbxContractCheck.CREATE_CHECK,
		SbxContractCheck.RULE_CHECK,
		SbxContractCheck.START_CHECK,
		SbxContractCheck.REGISTRATION_CHECK,
		SbxContractCheck.LISTING_CHECK,
		SbxContractCheck.SUBSTITUTION_CHECK,
		SbxContractCheck.ORPHAN_CHECK,
	];

	/** Does a secret registered like the wrapper does reach an HTTP server as the real value on this sbx? */
	static plaintextSubstitutionExpected(version: string, setting: string): boolean {
		// 0.51.0 substitutes over plain HTTP; 0.55.x only over HTTPS (documented and measured, FLOW-66); 0.56.0+ with the setting.
		if (!isSbxVersionAtLeast(version, '0.55.0')) {
			return true;
		}
		if (!isSbxVersionAtLeast(version, '0.56.0')) {
			return false;
		}
		return setting === 'localhost' || setting === 'all';
	}

	/** `--image <ref>`, else CONTRACT_IMAGE, else flow-sandbox:m9. */
	static parseImage(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): string {
		const index = argv.indexOf('--image');
		if (index >= 0) {
			const value = argv[index + 1];
			if (value === undefined || value.startsWith('-')) {
				throw new Error('--image needs a value, for example --image flow-sandbox:m9.');
			}
			return value;
		}
		const fromEnv = env['CONTRACT_IMAGE'];
		return fromEnv !== undefined && fromEnv !== '' ? fromEnv : DEFAULT_IMAGE;
	}

	static summarize(results: readonly ContractCheckResult[]): { ok: boolean; line: string } {
		const failed = results.filter(result => !result.ok);
		return failed.length === 0
			? { ok: true, line: `PASS sbx contract: ${results.length} checks` }
			: { ok: false, line: `FAIL sbx contract: ${failed.length} of ${results.length} checks failed` };
	}

	private readonly results: ContractCheckResult[] = [];

	constructor(private readonly options: SbxContractCheckOptions) {}

	/** Runs the checks once; returns one result per check. Never throws for an sbx failure: it is the result. */
	async run(): Promise<ContractCheckResult[]> {
		const { sbx } = this.options;
		const version = await this.checkVersion();
		if (version === undefined) {
			return this.results;
		}
		const setting = await this.checkSetting(version);
		const sandbox = `flow-sbx-contract-${randomBytes(4).toString('hex')}`;
		const placeholder = CredentialPlaceholder.generate();
		let secretRegistered = false;
		try {
			if (!(await this.step(SbxContractCheck.CREATE_CHECK, () => this.create(sandbox)))) {
				return this.results;
			}
			const port = this.options.oracle.port;
			await this.step(SbxContractCheck.RULE_CHECK, async () => {
				await sbx.allowNetwork({ sandbox, resources: [`localhost:${port}`] });
				return `localhost:${port}`;
			});
			if (
				!(await this.step(SbxContractCheck.START_CHECK, async () => {
					const started = await sbx.exec({ sandbox, command: ['bash', '-c', 'true'] });
					if (started.exitCode !== 0) {
						throw new Error(`exit code ${started.exitCode}: ${started.stderr.trim()}`);
					}
					return 'started';
				}))
			) {
				return this.results;
			}
			secretRegistered = true;
			if (!(await this.step(SbxContractCheck.REGISTRATION_CHECK, () => this.register(sandbox, placeholder)))) {
				return this.results;
			}
			await this.step(SbxContractCheck.LISTING_CHECK, () => this.listing(sandbox, placeholder));
			await this.verdict(SbxContractCheck.SUBSTITUTION_CHECK, () =>
				this.substitution(sandbox, placeholder, version, setting)
			);
		} finally {
			await this.cleanup(sandbox, placeholder, secretRegistered);
		}
		return this.results;
	}

	private async checkVersion(): Promise<string | undefined> {
		let found: string | undefined;
		await this.step(SbxContractCheck.VERSION_CHECK, async () => {
			const read = (await this.options.sbx.readVersion()).version;
			if (!isSupportedSbxVersion(read)) {
				throw new Error(
					`sbx ${read} is not validated (validated: ${describeSupportedSbxVersions()}). Run this check on the new version BEFORE adding it to SUPPORTED_SBX_VERSIONS (src/sbx/PinnedSbxVersion.ts).`
				);
			}
			found = read;
			return read;
		});
		return found;
	}

	private async checkSetting(version: string): Promise<string> {
		if (!isSbxVersionAtLeast(version, '0.56.0')) {
			this.record({
				name: SbxContractCheck.SETTING_CHECK,
				ok: true,
				skipped: true,
				detail: `skipped: the setting does not exist before sbx 0.56.0 (found ${version})`,
			});
			return 'n/a';
		}
		let value = 'unreadable';
		await this.step(SbxContractCheck.SETTING_CHECK, async () => {
			value = await this.options.sbx.readSettingText(PLAINTEXT_SETTING);
			if (value !== 'localhost' && value !== 'all') {
				throw new Error(
					`${PLAINTEXT_SETTING} is "${value}", so plain-HTTP substitution is off. Fix: run  ${SETTING_FIX}`
				);
			}
			return value;
		});
		return value;
	}

	private async create(sandbox: string): Promise<string> {
		const { image, mounts } = this.options;
		try {
			await this.options.sbx.create({
				name: sandbox,
				agent: 'claude',
				mounts,
				cpus: 2,
				memory: '2g',
				image,
				pull: 'never',
			});
		} catch (error) {
			throw new Error(
				`${describe(error)} (image ${image}: build or load it first, see image/build-image.mjs, or pass --image)`
			);
		}
		return `${sandbox} from ${image}`;
	}

	private async register(sandbox: string, placeholder: string): Promise<string> {
		await this.options.sbx.setSecret({
			sandbox,
			// The same registration as SandboxCredentialAccess.
			hosts: ['localhost', 'host.docker.internal'],
			envVar: CREDENTIAL_TOKEN_VARIABLE,
			placeholder,
			valueCommand: this.options.secret.valueCommand,
			header: 'Authorization',
		});
		return this.options.headerWasRetried()
			? 'without --header (this sbx refused it for a local secret; the wrapper retry path)'
			: 'with --header Authorization';
	}

	private async listing(sandbox: string, placeholder: string): Promise<string> {
		const text = await this.options.secretList();
		const line = text
			.split(/\r?\n/)
			.find(candidate => candidate.includes(sandbox) && candidate.includes(placeholder));
		if (line === undefined) {
			throw new Error(
				`no line of \`sbx secret ls\` holds both ${sandbox} and its placeholder:\n${text.slice(0, 400)}`
			);
		}
		if (!this.options.headerWasRetried() && !line.includes('Authorization')) {
			throw new Error(
				`the secret was registered with --header Authorization but its \`sbx secret ls\` line does not show it: ${line.slice(0, 200)}`
			);
		}
		return 'listed';
	}

	private async substitution(
		sandbox: string,
		placeholder: string,
		version: string,
		setting: string
	): Promise<ContractCheckResult> {
		const { oracle, secret } = this.options;
		const name = SbxContractCheck.SUBSTITUTION_CHECK;
		await new Promise(resolve => setTimeout(resolve, this.options.settleMs ?? 3000));
		oracle.clear();
		const port = oracle.port;
		const curl = await this.options.sbx.exec({
			sandbox,
			command: [
				'bash',
				'-c',
				`curl -sS -m 10 -o /dev/null -H "Authorization: Bearer \${${CREDENTIAL_TOKEN_VARIABLE}}" "http://host.docker.internal:$1/x"`,
				'sbx-contract-check',
				String(port),
			],
			env: { [CREDENTIAL_TOKEN_VARIABLE]: placeholder },
		});
		const got = oracle.lastAuthorization();
		const expected = SbxContractCheck.plaintextSubstitutionExpected(version, setting);
		if (got === undefined) {
			return {
				name,
				ok: false,
				detail: `no request reached the server (curl exit code ${curl.exitCode}: ${curl.stderr.trim() || 'no error output'}). Check the network rule localhost:${port} and that the image has curl.`,
			};
		}
		if (got === `Bearer ${secret.value}`) {
			return {
				name,
				ok: true,
				detail: expected
					? 'the server saw the real secret'
					: `the server saw the real secret although sbx ${version} (setting ${setting}) is not expected to substitute over plain HTTP: update plaintextSubstitutionExpected and the README`,
			};
		}
		const forwarded = got === `Bearer ${placeholder}`;
		const seen = forwarded
			? 'the sbx proxy forwarded the placeholder unchanged'
			: `the server saw an unexpected Authorization header (${got.slice(0, 12)}..., ${got.length} characters)`;
		const known = expected
			? 'substitution is expected on this sbx, so this is a regression'
			: `plain HTTP is not substituted on this sbx (documented): sbx ${version}, ${PLAINTEXT_SETTING}=${setting}`;
		return { name, ok: false, detail: `${seen}; ${known}` };
	}

	private async cleanup(sandbox: string, placeholder: string, secretRegistered: boolean): Promise<void> {
		const { sbx } = this.options;
		const problems: string[] = [];
		// sbx keeps the secrets of a removed sandbox: remove the secret first, then the sandbox.
		if (secretRegistered) {
			try {
				await sbx.removeSecret({ sandbox, placeholder });
			} catch (error) {
				problems.push(`secret rm: ${describe(error)}`);
			}
		}
		try {
			await sbx.remove(sandbox);
		} catch (error) {
			// Nothing was created when create failed: not a problem of this run.
			if (!(error instanceof SandboxError && error.kind === 'not-found')) {
				problems.push(`rm: ${describe(error)}`);
			}
		}
		let listed = '';
		try {
			listed = await this.options.secretList();
		} catch (error) {
			problems.push(`secret ls: ${describe(error)}`);
		}
		if (listed.includes(sandbox)) {
			problems.push(
				`the secrets of ${sandbox} remain; remove them with: sbx secret rm --sandbox ${sandbox} --placeholder ${placeholder} --force`
			);
		}
		this.record({
			name: SbxContractCheck.ORPHAN_CHECK,
			ok: problems.length === 0,
			detail: problems.length === 0 ? 'clean' : problems.join('; '),
		});
	}

	private async step(name: string, action: () => Promise<string>): Promise<boolean> {
		return this.verdict(name, async () => ({ name, ok: true, detail: await action() }));
	}

	private async verdict(name: string, action: () => Promise<ContractCheckResult>): Promise<boolean> {
		try {
			const result = await action();
			this.record(result);
			return result.ok;
		} catch (error) {
			this.record({ name, ok: false, detail: describe(error) });
			return false;
		}
	}

	private record(result: ContractCheckResult): void {
		this.results.push(result);
		const label = result.skipped === true ? 'SKIP' : result.ok ? 'PASS' : 'FAIL';
		this.options.log?.(`${label} ${result.name}: ${result.detail}`);
	}
}

function describe(error: unknown): string {
	return getBareErrorMessage(error);
}
