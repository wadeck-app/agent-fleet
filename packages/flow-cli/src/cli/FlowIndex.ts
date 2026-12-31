#!/usr/bin/env node
import { UpdateManager } from '@wadeck-app/shared-cli';
import { cliLogsCommand } from '@wadeck-app/shared-cli/CliMetaCommands';
import { isReleaseVersion } from '@wadeck-app/shared-cli/ReleaseVersion';
import { resolveOwnBundlePath } from '@wadeck-app/shared-cli/resolveOwnBundlePath';
import { Command } from 'commander';
import { logsDirOf } from 'flow-core';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FlowConfigLoader } from '../config/FlowConfig.js';
import { flowConfigDir } from '../config/FlowConfigDir.js';
import { appCoreModuleOptions } from '../daemon/AppModuleLocator.js';
import { Daemon } from '../daemon/Daemon.js';
import { writeDaemonLog } from '../daemon/DaemonLog.js';
import { clearDaemonStartError, recordDaemonStartError } from '../daemon/DaemonStartError.js';
import { resolveDaemonPort } from '../daemon/resolveDaemonPort.js';
import { resolveIdleCheckInterval } from '../daemon/resolveIdleCheckInterval.js';
import { resolveIdleStopDisabled } from '../daemon/resolveIdleStopDisabled.js';
import { resolveSleepInhibit } from '../daemon/resolveSleepInhibit.js';
import { registerDistributeCommand } from '../distribute/DistributeCommand.js';
import { registerRemoteCommand } from '../distribute/RemoteCommand.js';
import { createFlowEventPublisher } from '../events/createFlowEventPublisher.js';
import { describeCommandLine } from './CommandLineLog';
import { consumeDaemonModeFlag } from './DaemonModeFlag';
import { EntryPoint } from './EntryPoint';
import { FLOW_BUNDLE_NAME } from './FlowBundleName.js';
import { ReplicatedApplierInvocation } from './ReplicatedApplierInvocation.js';
import { withVersionFlagAlias } from './VersionFlagAlias.js';
import { registerCancelCommand } from './commands/CancelCommand';
import { buildCliCommand } from './commands/CliCommand.js';
import { formatCliError } from './commands/CliErrorOutput';
import { describeCliFailure } from './commands/CliFailureText';
import { registerCostCommand } from './commands/CostCommand';
import { registerDaemonAgentCommand } from './commands/DaemonAgentCommand';
import { printDaemonPid, runStatusCommand, runStopCommand } from './commands/DaemonLifecycleCommands';
import { registerDocsCommand } from './commands/DocsCommand';
import { registerHistoryCommand } from './commands/HistoryCommand';
import { registerPauseCommand, registerUnpauseCommand } from './commands/PauseCommand';
import { registerPluginsCommand } from './commands/PluginsCommand';
import { registerPruneCommand } from './commands/PruneCommand';
import { registerResumeCommand } from './commands/ResumeCommand';
import { registerRunCommand } from './commands/RunCommand';
import { registerShowCommand } from './commands/ShowCommand';
import { startDaemonCommand } from './commands/StartCommand';
import { registerValidateCommand } from './commands/ValidateCommand';
import { registerVersionsCommand } from './commands/VersionsCommand';
import { registerWorkerCommand } from './commands/WorkerCommand';
import { registerWorkerSourceCommand } from './commands/WorkerSourceCommand';
import { VERSION } from './version.js';

const CONCEPTS_TEXT = `
Concepts:
  flow      A YAML file defining a sequence of steps (model, script, subflow, user_intervention)
  flow ID   The "id:" field at the top of a flow YAML file; used to run/show/history a flow
  version   The "version:" field (semver) of a flow; a run records the version it ran. "flow run <id>" runs the latest, "flow run <id>@1.2.0" a given one
  daemon    Background service that executes flows; required for "run", "start", "stop", "status"
  config    ~/.config/flow/config.yaml  (XDG_CONFIG_HOME overrides ~/.config)
`;

const EXIT_CODES_TEXT = `
Exit codes:
  0  success
  1  error
  2  daemon not running
  3  not found; also: the daemon could not be started (flow run, flow start; the cause is printed)

Status --json fields (flow status --json):
  { running: boolean, version?: string, pid?: number }

Environment variables:
  XDG_CONFIG_HOME   Override base config directory (default: ~/.config)
  FLOW_PROJECT      Project (name, alias or id) used when -p/--project is not given; default: the registered project containing the cwd (see: project add)
  FLOW_DAEMON_MODE  Internal - set to "1" by "flow start" to launch daemon mode
  FLOW_DAEMON_PORT  Daemon command port, 0 to let the OS pick one (default: standard range 47823-47833)
  FLOW_DAEMON_IDLE_CHECK_MS  Internal - how often the daemon checks whether it is idle and can stop (default: 30000)
  FLOW_DAEMON_NO_IDLE_STOP  Internal - set to "1" to keep the daemon alive when idle, for tests that must not depend on the idle stop
  FLOW_DAEMON_INHIBIT_SLEEP  Linux and macOS - the daemon keeps the machine awake while a run is active (systemd-inhibit / caffeinate); set to "0" to turn it off (default: on)

Daemon-required commands: run, start, stop, status
Standalone commands:      show, validate, history, cost, prune, versions, docs, logs, cli, daemon uninstall-agent`;

const DAEMON_DIR = flowConfigDir();

// ---------------------------------------------------------------------------
// Daemon lifecycle commands
// ---------------------------------------------------------------------------

async function registerDaemonCommands(program: Command): Promise<void> {
	// flow start -- spawn the daemon detached (once, even for concurrent calls) and return when it is up
	program
		.command('start')
		.description('Start the flow daemon in the background')
		.action(async () => {
			await startDaemonCommand(DAEMON_DIR, text => process.stdout.write(text));
		});

	// flow stop -- POST /quit to the running daemon
	program
		.command('stop')
		.description('Stop the running flow daemon')
		.action(async () => {
			await runStopCommand(DAEMON_DIR);
		});

	// flow status -- query daemon health, print running state/version/pid
	program
		.command('status')
		.description('Show the current daemon status')
		.option('--json', 'Machine-readable JSON output')
		.action(async (opts: { json?: boolean }) => {
			// TTY detection disabled: always use human-readable format unless --json is passed
			await runStatusCommand(DAEMON_DIR, opts.json === true);
		});
}

/** Set by main() from the environment it started with; the variable itself is removed there (DaemonModeFlag). */
let startedAsDaemon = false;

async function main(): Promise<void> {
	// Taken out of the environment at once: everything this process starts inherits that environment, and a child that
	// carries the variable is a daemon whatever its arguments (a queue subscriber's `flow run` exited 0 doing nothing).
	startedAsDaemon = consumeDaemonModeFlag(process.env);
	// Daemon-only mode: spawned by `flow start`, keeps the daemon running without any CLI command.
	if (startedAsDaemon) {
		const { config, legacyWarning } = FlowConfigLoader.loadForDaemon(DAEMON_DIR);
		// Printed by the daemon itself, since this is the process whose behaviour the ignored
		// file would have changed.
		if (legacyWarning !== undefined) {
			process.stderr.write(`[flow] ${legacyWarning}\n`);
		}
		// Must run before any worker is forked: ForkWorkerSource/WindowsDaemonEnv forward these
		// two vars from this process's own env, never overriding an operator's explicit export.
		FlowConfigLoader.applyOpenCodeEnvDefaults(config);
		// The packaged app-modules (flow, flow-chart) are registered with app-core (best-effort) once the daemon is up.
		// A release build registers a COPY under <config>/flow/app-module/<id>/<version> (app-core loads a module in place: the package
		// folder must stay free for `flow cli update`); a dev build or a source checkout registers the folder it runs from.
		const appCoreModules = appCoreModuleOptions(import.meta.url, message =>
			writeDaemonLog(logsDirOf(DAEMON_DIR), 'error', `[AppCoreRegistration] ${message}`)
		).map(module =>
			isReleaseVersion(VERSION)
				? { ...module, stageInto: path.join(DAEMON_DIR, 'app-module', module.id) }
				: module
		);
		const eventPublisher = createFlowEventPublisher(process.env, (level, message) =>
			writeDaemonLog(logsDirOf(DAEMON_DIR), level, message)
		);
		const port = resolveDaemonPort(process.env);
		const idleCheckIntervalMs = resolveIdleCheckInterval(process.env);
		const idleStopDisabled = resolveIdleStopDisabled(process.env);
		const sleepInhibit = resolveSleepInhibit(process.env, process.platform);
		if (sleepInhibit.problem !== undefined) {
			writeDaemonLog(logsDirOf(DAEMON_DIR), 'error', sleepInhibit.problem);
		}
		if (sleepInhibit.notice !== undefined) {
			writeDaemonLog(logsDirOf(DAEMON_DIR), 'info', sleepInhibit.notice);
		}
		await Daemon.start(config, DAEMON_DIR, {
			// Started by `flow run` / `flow start` because none answered: if one answers by now (concurrent runs each
			// start one), it stays, with its executions.
			existingDaemon: 'yield',
			appCoreModules,
			eventPublisher,
			...(port === undefined ? {} : { port }),
			...(idleCheckIntervalMs === undefined ? {} : { idleCheckIntervalMs }),
			...(idleStopDisabled ? { idleStopDisabled } : {}),
			keepAwake: sleepInhibit.mode,
		});
		// Up: the reason of an earlier failed start no longer describes anything.
		clearDaemonStartError(DAEMON_DIR);
		// Event loop drains naturally when the daemon shuts down (via /quit or SIGTERM).
		return;
	}

	// Handle --pid before Commander parsing: exit early with daemon PID
	if (process.argv.slice(2).includes('--pid')) {
		await printDaemonPid(DAEMON_DIR);
		return;
	}

	// Log every CLI invocation to ~/.config/flow/logs/YYYY-MM-DD.ndjson
	try {
		const logsDir = logsDirOf(flowConfigDir());
		const args = process.argv.slice(2);
		// Input values are omitted: any input may be a secret and the log is a plain file.
		writeDaemonLog(logsDir, 'info', describeCommandLine(args));
	} catch {
		// never block the CLI on logging failure
	}

	// Show update notice from a previous background update run
	const updateManager = new UpdateManager('@wadeck-app/flow-cli');
	// The replicated-log appliers only write state: no notice read, no updater spawned (see ReplicatedApplierInvocation).
	const isReplicatedApplier = ReplicatedApplierInvocation.matches(process.argv.slice(2));
	const updateState = isReplicatedApplier ? undefined : updateManager.readAndClearState();
	if (updateState?.status === 'success') {
		process.stderr.write(`[flow] Updated to v${updateState.targetVersion ?? updateState.newVersion}\n`);
	}
	if (updateState?.status === 'rolled-back') {
		process.stderr.write(
			`[flow] Update to v${updateState.targetVersion} failed (self-check failed). Rolled back to v${updateState.previousVersion}. Run: flow cli update --log\n`
		);
	}
	if (updateState?.status === 'update-failed') {
		process.stderr.write(`[flow] Update check failed (${updateState.reason}). Run: flow cli update\n`);
	}

	const program = new Command();
	program
		.name('flow')
		.version(VERSION, '-V, --version', 'output the version number (-v works too)')
		.description('CLI for running and validating agent flows');
	// Register --pid as a documented option (handled before parseAsync above)
	program.option('--pid', 'Show the daemon PID and exit');
	program.addHelpText('before', CONCEPTS_TEXT);
	program.addHelpText('after', EXIT_CODES_TEXT);

	registerDocsCommand(program);
	registerShowCommand(program);
	registerValidateCommand(program);
	registerRunCommand(program);
	registerResumeCommand(program);
	registerCancelCommand(program);
	registerPauseCommand(program);
	registerUnpauseCommand(program);
	registerHistoryCommand(program);
	registerCostCommand(program);
	registerPruneCommand(program);
	registerVersionsCommand(program);
	registerRemoteCommand(program);
	registerWorkerCommand(registerWorkerSourceCommand(program));
	registerDistributeCommand(program);
	registerPluginsCommand(program);
	registerDaemonAgentCommand(program);
	program.addCommand(buildCliCommand());
	await registerDaemonCommands(program);

	// Top-level alias for `flow cli logs`
	program
		.command('logs')
		.description("Alias for: flow cli logs  (print today's daemon log)")
		.option('--follow', 'Follow the log file (tail -f style)')
		.action(async (opts: { follow?: boolean }) => {
			await cliLogsCommand(flowConfigDir(), { follow: opts.follow ?? false });
		});

	// Catch unknown top-level commands (must be registered after all addCommand calls, before parseAsync)
	program.on('command:*', (operands: string[]) => {
		const msg = `[flow] Unknown command: ${(operands as string[]).join(' ')}\n       Run: flow --help\n`;
		// Write to stderr only -- the bin shim runs the bundle with inherited stdio, so stderr reaches the terminal.
		process.stderr.write(msg);
		process.exit(1);
	});

	// Schedule background updater even when a command throws
	const bundlePath = resolveOwnBundlePath(FLOW_BUNDLE_NAME, fileURLToPath(import.meta.url));
	try {
		await program.parseAsync(withVersionFlagAlias(process.argv));
	} finally {
		// VERSION lets shared-cli refuse to spawn for a dev build (no mutating npm install -g from a repo checkout; incident 2026-10-25).
		if (!isReplicatedApplier) {
			updateManager.scheduleBackgroundUpdate(bundlePath, 'flow-updater.cjs', VERSION);
		}
	}
}

const isEntryPoint =
	EntryPoint.isInvoked(process.argv[1], fileURLToPath(import.meta.url)) ||
	process.argv[1]?.endsWith('FlowIndex.js') === true ||
	process.argv[1]?.endsWith('FlowIndex.ts') === true;

if (isEntryPoint) {
	main().catch((error: unknown) => {
		if (startedAsDaemon) {
			// A detached daemon has no terminal: the command that spawned it learns why it died from this record and the log.
			recordDaemonStartError(DAEMON_DIR, error);
		}
		// violations-suppress: security/no-raw-err-in-cli describeCliFailure prints the message only (stack under FLOW_DEBUG=1)
		process.stderr.write(`${formatCliError(describeCliFailure(error))}\n`);
		process.exit(1);
	});
}
