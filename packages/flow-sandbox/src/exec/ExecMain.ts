import { flowConfigDir } from 'flow-cli/src/config/FlowConfigDir';
import { WorkerAdapter } from 'flow-cli/src/worker/WorkerAdapter';
import { DefaultProcessLauncher, StepRunner, type StepRunnerConfig } from 'flow-engine';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';
import { hostHomeDirectory } from 'shared-common/utils/HostHomeDirectory';

import { AwsCliStub } from '../aws/AwsCliStub';
import { AwsCredentialExporter } from '../aws/AwsCredentialExporter';
import { CleanupStack } from '../lifecycle/CleanupStack';
import { CrashGuard } from '../lifecycle/CrashGuard';
import { HostCredentialEndpoint } from '../credentials/HostCredentialEndpoint';
import { hostFactsFor } from '../workspace/HostFacts';
import { LeftoverSandboxes } from '../leftover/LeftoverSandboxes';
import { NodeCommandRunner } from '../runtime/NodeCommandRunner';
import { PresenceDirectory } from '../leftover/PresenceDirectory';
import { PrivateAcl } from '../secret-files/PrivateAcl';
import { isProcessAlive } from '../leftover/ProcessLiveness';
import { RenewingCredentialSource } from '../credentials/RenewingCredentialSource';
import { RunMounts } from '../workspace/RunMounts';
import { SandboxCapacity } from '../lifecycle/SandboxCapacity';
import { SandboxLifecycle } from '../lifecycle/SandboxLifecycle';
import type { SandboxLog } from '../common/SandboxLog';
import { SbxCliRuntime } from '../sbx/SbxCliRuntime';
import { SbxPrerequisiteCheck } from '../sbx/SbxPrerequisiteCheck';
import { StaleTempSweep } from '../lifecycle/StaleTempSweep';
import { SystemClock } from '../timing/SystemClock';
import { SystemScheduler } from '../timing/SystemScheduler';
import { WrapperLog } from '../common/WrapperLog';
import { WrapperPresence } from '../leftover/WrapperPresence';
import { DaemonLink } from '../harness/DaemonLink';
import { EnvironmentCommandRunner } from '../harness/EnvironmentCommandRunner';
import { HarnessConfigParser } from '../harness/HarnessConfig';
import { RelayRegistration } from '../harness/RelayRegistration';
import { ExecSandboxPreparer } from './ExecSandboxPreparer';
import { ExecWrapper, type StepExecutor } from './ExecWrapper';
import { FlowSourceLookup } from './reporting/FlowSourceLookup';
import { HostScriptEnvironment } from './launcher/HostScriptEnvironment';
import { HostScriptLauncher } from './launcher/HostScriptLauncher';
import { McpCallbackRules } from './launcher/McpCallbackRules';
import { ProfileReadinessCheck } from './reporting/ProfileReadinessCheck';
import { RoutingPreflight } from './reporting/RoutingPreflight';
import { SbxProcessLauncher } from './launcher/SbxProcessLauncher';
import { StepCommandTranslator } from './translation/StepCommandTranslator';
import { VmEnvironmentFilter } from './translation/VmEnvironmentFilter';
import { VmExecutableLookup } from './translation/VmExecutableLookup';
import { VmFileStager } from './translation/VmFileStager';
import { WorkerLogShipper } from './reporting/WorkerLogShipper';

/** Version string the wrapper reports to the daemon (`flow worker list`). */
const EXEC_VERSION = 'sandbox-exec-m7';

/**
 * Entry of the exec variant (milestone M7): `node --import tsx packages/flow-sandbox/scripts/ExecWrapper.mjs <options>`,
 * launched by a built-in:command source. The options are the ones of the relay harness (HarnessConfigParser).
 * Resolves when the wrapper is over; a configuration error or a failed prerequisite rejects with a message that says what
 * to do. The wiring itself has no unit test (like HarnessMain); the live check covers it.
 */
export async function runExecWrapper(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<void> {
	const config = new HarnessConfigParser('ExecWrapper.mjs').parse(
		argv,
		env,
		PresenceDirectory.defaultPath(hostHomeDirectory())
	);
	// The launch credential was read into the config: no program started from here on inherits it.
	delete env['FLOW_WORKER_TOKEN'];
	// Copies exactly what this process prints (the WrapperLog lines go to stderr) to the daemon, once the daemon enables it.
	const workerLogs = new WorkerLogShipper({
		clock: new SystemClock(),
		scheduler: new SystemScheduler(),
		// Written to the file descriptor directly: going through the watched stderr would ship the failure report itself.
		onSendFailure: error =>
			fs.writeSync(
				2,
				`could not ship the wrapper output to the daemon (further failures are not reported, lines are counted as dropped): ${getBareErrorMessage(error)}\n`
			),
	});
	workerLogs.install(process.stdout, process.stderr);
	const log = new WrapperLog('exec', config.logFile);
	log.info(
		`starting: wrapper ${config.wrapperId}, source ${config.sourceId}, projects ${config.projectIds.join(',')}, labels ${config.labels.join(',')}, image ${config.image ?? '(agent default)'}`
	);
	// What the wrapper can know about its routing: how its source was declared (never the flow). One line, a warning unless the source has a plugin ref.
	new RoutingPreflight({
		sourceId: config.sourceId,
		lookup: () => new FlowSourceLookup(flowConfigDir()).find(config.sourceId),
		log,
	}).run();
	// The daemon may start a second wrapper while the first one is still starting: the wrapper id is the lock.
	const presence = new WrapperPresence(config.presenceDirectory, isProcessAlive, process.pid);
	if (presence.isWrapperAlive(config.wrapperId)) {
		throw new Error(
			`An exec wrapper with wrapper id "${config.wrapperId}" is already running (presence file in ${config.presenceDirectory}). Only one wrapper per id may run; this launch exits. Use another --wrapper-id for a second wrapper.`
		);
	}
	// What a hard-killed earlier wrapper left in the temp directory (secret directories) goes now, each removal logged.
	new StaleTempSweep({ tempDirectory: os.tmpdir(), presence, clock: new SystemClock(), log }).run();
	presence.publish(config.wrapperId, undefined);
	// Everything acquired from here on is released by this stack, whatever fails later (prerequisites, startup, run).
	const cleanup = new CleanupStack(log);
	// A crash (uncaught exception, unhandled rejection) must not leave the VM running or the port and secrets behind.
	new CrashGuard({
		source: { on: (event, listener) => process.on(event, listener) },
		cleanup,
		log,
		exit: code => process.exit(code),
	}).install();
	cleanup.add('withdraw the presence file', () => presence.withdraw(config.wrapperId));
	try {
		const runtime = new SbxCliRuntime({ log });
		await requirePrerequisites(runtime, log, config.acceptSshAgentForwarding);
		const leftovers = new LeftoverSandboxes(runtime, new SystemClock(), log, presence);
		await leftovers.reportAtStart();
		await leftovers.reapOwn(config.wrapperId, new Set());

		const secretsDirectory = fs.mkdtempSync(path.join(os.tmpdir(), `flow-sbx-exec-secrets-${config.wrapperId}-`));
		// The secret files made in it are the wrapper's own; on Windows only the current user may read them.
		PrivateAcl.restrictToCurrentUser(secretsDirectory, 'directory');
		cleanup.add('remove the secrets directory', () =>
			fs.rmSync(secretsDirectory, { recursive: true, force: true })
		);
		// The raw exporter: the readiness check uses it as is, the credential endpoint possibly wrapped (below).
		// TEST ONLY: FLOW_SANDBOX_AWS_STUB replaces the AWS CLI by a node script (loud warning, see AwsCliStub).
		const awsStub = AwsCliStub.fromEnvironment(env, process.execPath, message => log.warn(message));
		const awsExporter = new AwsCredentialExporter({
			...awsStub,
			commandRunner: new EnvironmentCommandRunner(new NodeCommandRunner(), config.awsEnvironment),
		});
		// The credential endpoint renews an expired SSO session behind GET /credentials (renewer run once, export retried once)
		// when ssoRenewCommand is set. The readiness check keeps the raw exporter (8 s limit) but starts the same renewer in the
		// background (shared instance: one single-flight, one backoff) when it finds the session expired.
		const renewingSource =
			config.ssoRenewCommand.length === 0
				? undefined
				: new RenewingCredentialSource({
						inner: awsExporter,
						commandRunner: new EnvironmentCommandRunner(new NodeCommandRunner(), config.awsEnvironment),
						argv: config.ssoRenewCommand,
						log,
						...(config.logFile === undefined ? {} : { logHint: config.logFile }),
					});
		const endpoint = new HostCredentialEndpoint({
			source: renewingSource ?? awsExporter,
			profiles: config.profiles.hostProfiles(),
			log,
			wallClock: () => new Date(),
		});
		await endpoint.start();
		cleanup.add('stop the credential endpoint', () => endpoint.stop());

		const lifecycle = new SandboxLifecycle(
			{
				wrapperId: config.wrapperId,
				agent: config.agent,
				cpus: config.cpus,
				memory: config.memory,
				idleStopMinutes: config.idleStopMinutes,
				...(config.image === undefined ? {} : { image: config.image }),
				...(config.pull === undefined ? {} : { pull: config.pull }),
			},
			{
				runtime,
				scheduler: new SystemScheduler(),
				log,
				capacity: new SandboxCapacity(runtime, config.maxConcurrentSandboxes),
				presence,
			}
		);

		const lookup = new VmExecutableLookup(runtime);
		const mcpRules = new McpCallbackRules(runtime, log);
		const hostEnvironment = new VmEnvironmentFilter(process.env);

		let finish: () => void = () => undefined;
		const finished = new Promise<void>(resolve => (finish = resolve));
		const wrapper = new ExecWrapper({
			registration: new RelayRegistration({
				attachedProjectIds: config.projectIds,
				attachedProjects: config.projectPaths,
				labels: config.labels,
				authToken: config.workerToken,
				sourceId: config.sourceId,
				pid: process.pid,
				version: EXEC_VERSION,
			}),
			lifecycle,
			preparer: new ExecSandboxPreparer({
				runtime,
				endpoint,
				log,
				platform: process.platform,
				secretsDirectory,
				profiles: config.profiles,
				region: config.region,
				modelEnvironment: config.modelEnvironment,
				extraAllowedHosts: config.extraAllowedHosts,
			}),
			createExecutor: async ({ sandbox, tool, mounts, stopSandbox, ensureRunning, declaredEnvironmentNames }) => {
				await lookup.prime(sandbox);
				const launcher = new SbxProcessLauncher({
					runtime,
					sandbox,
					translator: new StepCommandTranslator({
						mounts,
						platform: process.platform,
						// On a POSIX host these are the places a host file can be told from a VM path (the mounts are known to RunMounts).
						hostDirectories: [os.tmpdir(), fs.realpathSync.native(os.tmpdir()), hostHomeDirectory()],
						stager: new VmFileStager({
							runtime,
							log,
							hostTempDirectory: os.tmpdir(),
							hostNodePath: process.execPath,
							platform: process.platform,
						}),
						environment: hostEnvironment,
						hostNodePath: process.execPath,
						log,
						declaredEnvironmentNames,
					}),
					lookup,
					mcpRules,
					log,
					stopSandbox,
					ensureRunning,
				});
				// The same engine as `flow worker`: WorkerAdapter + StepRunner, with the sandbox launcher as the one injection point.
				const adapter = new WorkerAdapter(mcpServers => {
					const stepRunnerConfig = {
						interactive: false,
						processLauncher: launcher,
						// The engine always offers its own MCP server (provideSteps). Only the claude path can rewrite it for the VM; a codex or opencode step is a plain prompt.
						...(tool === 'claude' && mcpServers.length > 0 ? { mcpServers } : {}),
					} as StepRunnerConfig;
					return new StepRunner(stepRunnerConfig);
				});
				return executorOver(adapter);
			},
			// A script step marked host: true: the same engine on the machine's own launcher, its environment allow-listed.
			createHostExecutor: ({ declaredEnvironmentNames }) => {
				const launcher = new HostScriptLauncher({
					inner: new DefaultProcessLauncher(),
					environment: new HostScriptEnvironment(),
					declaredEnvironmentNames,
					log,
				});
				return executorOver(
					new WorkerAdapter(
						() => new StepRunner({ interactive: false, processLauncher: launcher } as StepRunnerConfig)
					)
				);
			},
			log,
			workerLogs,
			readinessCheck: new ProfileReadinessCheck({
				aliases: config.profiles,
				credentialSource: awsExporter,
				clock: new SystemClock(),
				scheduler: new SystemScheduler(),
				log: line => log.info(line),
				...(renewingSource === undefined ? {} : { renewer: renewingSource }),
			}),
			createDaemon: handlers => new DaemonLink({ url: config.daemonUrl, log, ...handlers }),
			requireGuarantees: config.requireGuarantees,
			createMounts: (workspaceDir, workspaceMetaDir, readOnlyWorkspace, resolved) =>
				new RunMounts({
					workspaceDir,
					workspaceMetaDir,
					platform: process.platform,
					log,
					readOnlyWorkspace,
					resolved,
				}),
			now: () => Date.now(),
			onFinished: () => finish(),
		});

		for (const signal of ['SIGINT', 'SIGTERM'] as const) {
			process.on(signal, () => {
				void wrapper.shutdown(`received ${signal}`).then(() => finish());
			});
		}
		cleanup.add('shut the wrapper down', () => wrapper.shutdown('exit'));
		await wrapper.start();
		await finished;
	} finally {
		await cleanup.runAll();
		log.info(
			'exec wrapper stopped; a sandbox of the run, if any, is left STOPPED: `leftover list`, then `leftover remove <name>`.'
		);
	}
}

function executorOver(adapter: WorkerAdapter): StepExecutor {
	return {
		execute: (stepConfig, executionContext, send) =>
			adapter.execute(
				stepConfig as unknown as Parameters<WorkerAdapter['execute']>[0],
				executionContext as unknown as Parameters<WorkerAdapter['execute']>[1],
				send as unknown as Parameters<WorkerAdapter['execute']>[2]
			) as unknown as ReturnType<StepExecutor['execute']>,
	};
}

async function requirePrerequisites(
	runtime: SbxCliRuntime,
	log: SandboxLog,
	acceptSshAgentForwarding: boolean
): Promise<void> {
	const report = await new SbxPrerequisiteCheck(
		runtime,
		{ acceptSshAgentForwarding },
		hostFactsFor(process.env, message => log.warn(message))
	).run();
	for (const finding of report.findings) {
		if (finding.severity === 'warning' || finding.severity === 'error') {
			log.warn(`${finding.id}: ${finding.message}`);
		} else {
			log.info(`${finding.id}: ${finding.message}`);
		}
	}
	if (!report.ok) {
		throw new Error('The sandbox prerequisites are not met (see the findings above); nothing was started.');
	}
}
