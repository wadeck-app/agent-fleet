import type { Command } from 'commander';
import * as path from 'node:path';

import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import { FlowConfigLoader, type RequestTransportName } from '../config/FlowConfig.js';
import { flowConfigDir } from '../config/FlowConfigDir.js';
import { NodeProcessRunner, type ProcessResult, type ProcessRunner, ProgramNotFoundError } from '#cli/commands/NodeProcessRunner.js';
import { CARRIER_PROGRAM } from './CarrierCli.js';
import { RemoteActionParser } from './RemoteActionParser.js';
import { RemoteCommandLine, type RemoteInvocation, type RemoteRequest, RemoteUsageError } from './RemoteCommandLine.js';
import { buildRemoteManifest, formatRemoteManifest } from './RemoteManifest.js';
import { type RemoteOutcome, RemoteResultReader } from './RemoteResultReader.js';

const CARRIER_MISSING_TEXT =
	`The "${CARRIER_PROGRAM}" CLI was not found on PATH. flow remote runs the command through it: install it ` +
	`(see the install guide of the machine project, .claude/specs/2026-11-13_machine-network/install.md) and check with "${CARRIER_PROGRAM} --version".`;

/** Exit code of a usage or validation problem (nothing was sent). */
export const REMOTE_EXIT_USAGE = 2;
/** Exit code of every other failure of the remote call itself. */
export const REMOTE_EXIT_FAILURE = 1;

const MAX_OUTPUT_TEXT = '1 MiB';

const HELP_TEXT = `
Runs a flow command on another machine through the "machine" CLI (the target must allow the exact command).

Grammar:
  flow remote <machine> [--shell sh|bash|cmd|ps] [--json] <command>
    status
    history [-n <int>] [--offset <int>] [--status <enum>] [--flow <name>] [--id <hexid>]
    show <flowId>
    versions <flowId>
    run <flowId[@x.y.z]> [-i key=value ...] [-p <project>] [--wait] [--timeout <duration>]

Command sent (option order is fixed so one allow entry matches every call):
  flow status
  flow history --json [-n N] [--offset N] [--status S] [--flow F] [--id H]
  flow show <flowId> --json
  flow versions <flowId>
  flow run <ref> [-i k=v ...] [-p P] [--wait] [--timeout D] --json

flow remote manifest [--project <name>]
  Prints ONE JSON manifest (stdout only) listing the commands above as exact entries and typed templates, for the administrator of
  a target: flow remote manifest | machine batch-allow <target> --manifest - --shell sh --why "flow remote"   (add --check to validate only).
  --project <name> adds the exact entry of the sandbox image build (flow run on build-sandbox-image.yml) for that project.

Values are checked before anything is sent and never quoted or escaped. start, stop and prune are not supported.
--json prints the document of "machine run --json" as is.
Exit code: the remote exit code, 2 for a usage or validation problem, 1 for any other failure.
`;

/** Where the command writes; injected by tests. */
export interface RemoteOutput {
	stdout(text: string): void;
	stderr(text: string): void;
}

const processOutput: RemoteOutput = {
	stdout: text => void process.stdout.write(text),
	stderr: text => void process.stderr.write(text),
};

function truncationAdvice(invocation: RemoteInvocation, machine: string): string {
	switch (invocation.kind) {
		case 'history':
			return `Page the history (flow remote ${machine} history -n 20 --offset 0, then --offset 20, ...) or filter it with --status, --flow or --id.`;
		case 'show':
			return `The definition is too large to read this way: list its runs with flow remote ${machine} history --flow <name> -n 5, or run "flow show" on the target itself.`;
		case 'status':
		case 'versions':
		case 'run':
			return 'Run the command on the target itself to read the full output.';
	}
}

/**
 * Builds the command, runs `machine run --json`, reads its document and reports. Returns the exit code of `flow remote`.
 * Nothing is spawned when the request does not validate.
 */
export class RemoteExecutor {
	constructor(
		private readonly runner: ProcessRunner,
		private readonly output: RemoteOutput
	) {}

	async execute(request: RemoteRequest, json: boolean): Promise<number> {
		let invocation: RemoteInvocation;
		try {
			invocation = RemoteCommandLine.build(request);
		} catch (err) {
			if (err instanceof RemoteUsageError) {
				this.output.stderr(`[flow remote] ${getBareErrorMessage(err)}\n`);
				return REMOTE_EXIT_USAGE;
			}
			throw err;
		}
		let result: ProcessResult;
		try {
			result = await this.runner.run(CARRIER_PROGRAM, invocation.carrierArgs);
		} catch (err) {
			if (err instanceof ProgramNotFoundError) {
				this.output.stderr(`[flow remote] ${CARRIER_MISSING_TEXT}\n`);
				return REMOTE_EXIT_FAILURE;
			}
			throw err;
		}
		if (json && result.stdout !== '') {
			this.output.stdout(result.stdout.endsWith('\n') ? result.stdout : `${result.stdout}\n`);
		}
		return this.report(RemoteResultReader.read(result.stdout), invocation, request.machine, json, result);
	}

	private report(
		outcome: RemoteOutcome,
		invocation: RemoteInvocation,
		machine: string,
		json: boolean,
		result: ProcessResult
	): number {
		switch (outcome.kind) {
			case 'success':
				if (!json) {
					this.output.stdout(outcome.stdout);
					this.writeStderr(outcome.stderr);
				}
				return 0;
			case 'remote-failure':
				if (!json) {
					this.output.stdout(outcome.stdout);
					this.writeStderr(outcome.stderr);
				}
				this.output.stderr(
					`[flow remote] the command exited with code ${outcome.exitCode} on ${machine}: ${invocation.command}\n`
				);
				return outcome.exitCode;
			case 'truncated':
				this.output.stderr(
					`[flow remote] The output of "${invocation.command}" on ${machine} was cut at ${MAX_OUTPUT_TEXT} (stdout or stderr) and the command was stopped: what was received is incomplete. ${truncationAdvice(invocation, machine)}\n`
				);
				return REMOTE_EXIT_FAILURE;
			case 'timed-out':
				this.output.stderr(`[flow remote] timeout (${outcome.code}): ${outcome.message}\n`);
				return REMOTE_EXIT_FAILURE;
			case 'refused': {
				const lines = [`[flow remote] refused (${outcome.code}): ${outcome.message}`];
				if (outcome.reason !== undefined) {
					lines.push(`  reason: ${outcome.reason}`);
				}
				if (outcome.code === 'refused:not-allowed') {
					lines.push(
						`  The command is now in the requests of ${machine}; its owner must allow this exact text, then rerun: ${invocation.command}`
					);
				}
				this.output.stderr(`${lines.join('\n')}\n`);
				return REMOTE_EXIT_FAILURE;
			}
			case 'error':
				this.output.stderr(`[flow remote] error (${outcome.code}): ${outcome.message}\n`);
				return outcome.code === 'usage' ? REMOTE_EXIT_USAGE : REMOTE_EXIT_FAILURE;
			case 'unreadable': {
				const hint =
					result.stdout === ''
						? ` No output at all: check that "${CARRIER_PROGRAM}" is installed (${CARRIER_PROGRAM} --version).`
						: '';
				this.output.stderr(
					`[flow remote] Cannot read the answer of machine: ${outcome.problem}.${hint}\n` +
						`  machine exit code: ${result.exitCode ?? 'killed by a signal'}\n` +
						`  raw stdout: ${JSON.stringify(outcome.raw)}\n` +
						`  raw stderr: ${JSON.stringify(result.stderr)}\n`
				);
				return REMOTE_EXIT_FAILURE;
			}
		}
	}

	private writeStderr(text: string): void {
		if (text !== '') {
			this.output.stderr(text);
		}
	}
}

function flowConfigFile(): string {
	return path.join(flowConfigDir(), 'config.yml');
}

/** What `flow remote` prints when the configured transport is not `distribute`. */
export function remoteNeedsDistributeText(configFile: string): string {
	return (
		'[flow remote] flow remote needs requests.transport: distribute (it is "local"). ' +
		`Fix: add the line "  transport: distribute" under "requests:" in "${configFile}" (docs/flow-distribute.md).\n`
	);
}

export function registerRemoteCommand(
	program: Command,
	runner: ProcessRunner = new NodeProcessRunner(),
	output: RemoteOutput = processOutput,
	exit: (code: number) => void = code => void process.exit(code),
	getTransport: () => RequestTransportName = () => FlowConfigLoader.load(flowConfigFile()).requests.transport
): void {
	program
		.command('remote <machine> [command] [args...]')
		.description(
			'Run a flow command on another machine through the machine CLI (status, history, show, versions, run)'
		)
		.option('--shell <shell>', 'Shell of the target: sh, bash, cmd or ps (default: the one machine picks)')
		.option('--json', 'Print the JSON document of "machine run --json" as is')
		.option(
			'--project <name>',
			'Only for "flow remote manifest": the project the sandbox image build runs in (adds that entry)'
		)
		// Options of the remote command (-n, -i, -p, ...) are read by RemoteActionParser, not by commander.
		.allowUnknownOption()
		.addHelpText('after', HELP_TEXT)
		.action(
			async (
				machine: string,
				command: string | undefined,
				args: string[],
				opts: { shell?: string; json?: boolean; project?: string }
			) => {
				// The command is registered before the config is read: the transport is checked here, before anything is parsed or spawned.
				if (getTransport() !== 'distribute') {
					output.stderr(remoteNeedsDistributeText(flowConfigFile()));
					exit(REMOTE_EXIT_FAILURE);
					return;
				}
				// `flow remote manifest` (no command): the allow-set manifest for `machine batch-allow`, JSON only on stdout.
				if (command === undefined) {
					if (machine === 'manifest') {
						let manifest;
						try {
							manifest = buildRemoteManifest(opts.project === undefined ? {} : { project: opts.project });
						} catch (err) {
							if (err instanceof RemoteUsageError) {
								output.stderr(`[flow remote] ${getBareErrorMessage(err)}\n`);
								exit(REMOTE_EXIT_USAGE);
								return;
							}
							throw err;
						}
						if (opts.project === undefined) {
							output.stderr(
								'[flow remote] The sandbox image build entry is NOT in this manifest: it is an exact command and needs its project (flow remote manifest --project <name>).\n'
							);
						}
						output.stdout(formatRemoteManifest(manifest));
						return;
					}
					output.stderr(
						`[flow remote] Missing command after "${machine}": one of status, history, show, versions, run ("flow remote --help" shows the grammar).\n`
					);
					exit(REMOTE_EXIT_USAGE);
					return;
				}
				let action;
				try {
					action = RemoteActionParser.parse(command, args);
				} catch (err) {
					if (err instanceof RemoteUsageError) {
						output.stderr(`[flow remote] ${getBareErrorMessage(err)}\n`);
						exit(REMOTE_EXIT_USAGE);
						return;
					}
					throw err;
				}
				const code = await new RemoteExecutor(runner, output).execute(
					{ machine, action, ...(opts.shell === undefined ? {} : { shell: opts.shell }) },
					opts.json === true
				);
				if (code !== 0) {
					exit(code);
				}
			}
		);
}
