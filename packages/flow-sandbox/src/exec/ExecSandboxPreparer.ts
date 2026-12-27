import * as fs from 'node:fs';
import * as path from 'node:path';

import { CodexBedrockSettings } from '../aws/CodexBedrockSettings';
import { CredentialGlueInstaller } from '../credentials/CredentialGlueInstaller';
import { describeError } from '../common/ErrorText';
import type { HostCredentialEndpoint } from '../credentials/HostCredentialEndpoint';
import type { ModelTool } from '../runtime/ModelTool';
import type { ProfileAliases } from '../aws/ProfileAliases';
import type { RunMounts } from '../workspace/RunMounts';
import { SandboxCredentialAccess } from '../credentials/SandboxCredentialAccess';
import type { SandboxLog } from '../common/SandboxLog';
import { SandboxNetworkRules } from '../network/SandboxNetworkRules';
import type { SandboxRuntime } from '../SandboxRuntime';
import { ToolStoreRedirect } from '../workspace/ToolStoreRedirect';

type AttachedAccess = Awaited<ReturnType<SandboxCredentialAccess['attach']>>;

export type ExecStepType = 'model' | 'script';

export interface ExecSandboxPreparerOptions {
	runtime: SandboxRuntime;
	endpoint: HostCredentialEndpoint;
	log: SandboxLog;
	platform: NodeJS.Platform;
	/** Host directory for the private secret files; outside every mount. */
	secretsDirectory: string;
	/** The alias of each model tool (the host profiles behind them are the endpoint's `profiles`: it must expose all of them). */
	profiles: ProfileAliases;
	region: string;
	extraAllowedHosts?: readonly string[];
	/** Further environment for CLAUDE model steps, for example `ANTHROPIC_DEFAULT_SONNET_MODEL`. */
	modelEnvironment?: Readonly<Record<string, string>>;
}

export interface ExecPreparedSandbox {
	/**
	 * Makes the sandbox ready for a model tool: the first call attaches the credential access (never done for a script), then the
	 * network rules for the tool's hosts, its session store and its configuration. Idempotent. Call it before {@link envFor} for a tool.
	 */
	ensureTool(tool: ModelTool): Promise<void>;
	/** Environment merged into the `env` of each step of this type and tool (the wrapper's values win). */
	envFor(stepType: ExecStepType, tool: ModelTool | undefined): Readonly<Record<string, string>>;
	/** Undoes the credential access on a sandbox that still exists (a no-op when none was attached); not needed when the sandbox is removed. */
	detach(): Promise<void>;
}

/**
 * The exec variant of "sandbox ready for a run": the M2 credential access (sandbox-scoped network rules, credential
 * secret, VM-side `credential_process` glue) and, per model tool, the session store under `<meta>/sessions/<tool>`. There is
 * no bridge and no bridge token. The VM proxy variables are NOT copied into the model environment: `sbx exec` keeps the
 * sandbox's own environment, which already carries them (the relay variant needed VmProxyEnvironment only because the flow
 * worker isolates the environment of the model CLI it starts).
 *
 * Per tool (a step's `provider`): claude gets the Bedrock environment (its profile alias, region, `CLAUDE_CODE_USE_BEDROCK`, config
 * file, store); codex gets `CODEX_HOME` on the mount with a `config.toml` that selects the Bedrock provider (the engine passes
 * the model with `-m`); opencode gets the AWS profile and region and `XDG_DATA_HOME` on the mount. Everything credential-related
 * is LAZY: the access is attached, and a tool's hosts opened, when a model step of that tool is first served. A sandbox that
 * only runs script steps is never attached (no grant, secret, rule or glue file), and no credential reaches a script's environment.
 */
export class ExecSandboxPreparer {
	constructor(private readonly options: ExecSandboxPreparerOptions) {}

	/** Throws with the fix when the source has no alias for the tool of a model step; a script step (undefined) needs none. The wrapper calls it before any sandbox is created or used. */
	requireAlias(tool: ModelTool | undefined): void {
		this.options.profiles.requireFor(tool);
	}

	/**
	 * `requestedTool` undefined (a script-first sandbox) touches nothing: the credential access is attached by the first
	 * `ensureTool`. A defined one is ensured right here.
	 */
	async prepare(sandbox: string, mounts: RunMounts, requestedTool?: ModelTool): Promise<ExecPreparedSandbox> {
		const { options } = this;
		const rules = new SandboxNetworkRules(options.runtime, options.log);
		const environments = new Map<ModelTool, Readonly<Record<string, string>>>();
		const openHosts = new Set<string>();
		let access: AttachedAccess | undefined;
		let stores: ToolStoreRedirect | undefined;

		const attach = async (tool: ModelTool): Promise<AttachedAccess> => {
			const attached = await new SandboxCredentialAccess({
				runtime: options.runtime,
				endpoint: options.endpoint,
				networkRules: rules,
				glue: new CredentialGlueInstaller(options.runtime),
				translator: mounts.translator,
				tempDirectory: options.secretsDirectory,
				log: options.log,
			}).attach({
				sandbox,
				aliases: options.profiles.aliasNames(),
				region: options.region,
				tools: [tool],
				...(options.extraAllowedHosts === undefined ? {} : { extraAllowedHosts: options.extraAllowedHosts }),
			});
			for (const host of rules.resourcesFor(this.rulesRequest(sandbox, tool))) openHosts.add(host);
			return attached;
		};

		const prepareTool = (
			current: AttachedAccess,
			redirect: ToolStoreRedirect,
			tool: ModelTool
		): Readonly<Record<string, string>> => {
			const alias = options.profiles.aliasFor(tool);
			const store = redirect.prepare(tool);
			switch (tool) {
				case 'claude':
					return {
						...current.env,
						AWS_PROFILE: alias,
						CLAUDE_CODE_USE_BEDROCK: '1',
						...store.env,
						...(options.modelEnvironment ?? {}),
					};
				case 'codex':
					fs.writeFileSync(
						path.join(store.hostDirectory, 'config.toml'),
						CodexBedrockSettings.configToml({
							profileAlias: alias,
							region: options.region,
							disablePlugins: true,
						}),
						'utf8'
					);
					return { ...current.env, ...store.env };
				case 'opencode':
					return { ...current.env, AWS_PROFILE: alias, ...store.env };
				default:
					throw new Error(`No environment is defined for model tool "${String(tool)}".`);
			}
		};

		const ensureTool = async (tool: ModelTool): Promise<void> => {
			if (environments.has(tool)) {
				return;
			}
			// Before anything is attached or opened: a tool without an alias must leave the sandbox as it was.
			options.profiles.aliasFor(tool);
			if (access === undefined || stores === undefined) {
				const attached = await attach(tool);
				try {
					const redirect = new ToolStoreRedirect({
						translator: mounts.translator,
						workspaceMetaDir: mounts.metaMount().hostPath,
						platform: options.platform,
						codexDisablePlugins: true,
					});
					const environment = prepareTool(attached, redirect, tool);
					access = attached;
					stores = redirect;
					environments.set(tool, environment);
				} catch (error) {
					// The credential access was attached above: undo it so a retry does not meet "already has a credential grant".
					await attached.detach().catch(detachError => {
						options.log.warn(
							`Could not undo the credential access of "${sandbox}" after a failure: ${describeError(detachError)}`
						);
					});
					openHosts.clear();
					throw error;
				}
				options.log.info(
					`sandbox "${sandbox}" prepared (exec variant) for ${tool}: model env keys ${Object.keys(
						environments.get(tool) ?? {}
					)
						.sort()
						.join(',')}`
				);
				return;
			}
			const needed = rules.resourcesFor(this.rulesRequest(sandbox, tool)).filter(host => !openHosts.has(host));
			if (needed.length > 0) {
				await options.runtime.allowNetwork({ sandbox, resources: needed });
				for (const host of needed) openHosts.add(host);
				options.log.info(`network rules added for ${tool}: sandbox=${sandbox} resources=${needed.join(',')}`);
			}
			// The access already serves the tools prepared before: only the attach made by the very call that failed is undone.
			environments.set(tool, prepareTool(access, stores, tool));
		};

		if (requestedTool !== undefined) {
			await ensureTool(requestedTool);
		}

		return {
			ensureTool,
			envFor: (stepType, tool) => {
				if (stepType !== 'model') {
					return {};
				}
				const resolved = tool ?? 'claude';
				const environment = environments.get(resolved);
				if (environment === undefined) {
					throw new Error(
						`The sandbox "${sandbox}" is not prepared for ${resolved}: call ensureTool("${resolved}") before asking for its environment.`
					);
				}
				return environment;
			},
			detach: async () => {
				if (access === undefined) {
					return;
				}
				const attached = access;
				access = undefined;
				stores = undefined;
				environments.clear();
				openHosts.clear();
				await attached.detach();
			},
		};
	}

	private rulesRequest(sandbox: string, tool: ModelTool) {
		return {
			sandbox,
			endpointPort: this.options.endpoint.port,
			region: this.options.region,
			tools: [tool],
			...(this.options.extraAllowedHosts === undefined
				? {}
				: { extraAllowedHosts: this.options.extraAllowedHosts }),
		};
	}
}
