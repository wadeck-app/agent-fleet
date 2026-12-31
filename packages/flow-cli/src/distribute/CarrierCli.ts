import type { ProcessResult, ProcessRunner } from '#cli/commands/NodeProcessRunner.js';
import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

/*
 * The one adapter to the program that carries the distribution: binary name, command words, argument mapping and environment
 * names are written here and nowhere else in flow.
 */

export const CARRIER_PROGRAM = 'machine';

/** Set by the carrier for the command it runs for a replicated log entry. */
export const CARRIER_LOG_ENVIRONMENT = {
	proposalId: 'MACHINE_LOG_PROPOSAL_ID',
	at: 'MACHINE_LOG_AT',
	proposer: 'MACHINE_LOG_PROPOSER',
	self: 'MACHINE_LOG_SELF',
} as const;

export const CARRIER_ARGS = {
	listPeers: (): string[] => ['list', '--json'],
	inbox: (topic: string): string[] => ['inbox', '--topic', topic, '--json'],
	ack: (messageId: string): string[] => ['inbox', 'ack', messageId],
	send: (peer: string, topic: string, key: string): string[] => ['send', peer, topic, '--stdin', '--key', key, '--json'],
	/** Proposes a command text to the replicated log; `--stdin` only when the entry declares an input. */
	propose: (words: string[], withStdin: boolean): string[] => ['distribute', ...(withStdin ? ['--stdin'] : []), '--', ...words],
	runRemote: (target: string, shell: string | undefined, command: string): string[] => [
		'run',
		target,
		...(shell === undefined ? [] : ['--shell', shell]),
		'--json',
		'--',
		command,
	],
};

/** What to check when the request loop fails over this carrier. */
export const CARRIER_FIXES = {
	cycle: `check that the "${CARRIER_PROGRAM}" CLI works ("${CARRIER_PROGRAM} --version") and the request store is readable`,
	publication: `check that the "${CARRIER_PROGRAM}" CLI and its daemon run ("${CARRIER_PROGRAM} distribute status") and that the alias <@flow-apply> and the allow-set are signed on every machine (flow distribute check, docs/flow-distribute.md)`,
};

/** Starts the carrier program through an injected runner. */
export class CarrierCli {
	constructor(
		private readonly runner: ProcessRunner,
		private readonly program: string = CARRIER_PROGRAM,
	) {}

	/** Rejects when the program cannot be started; a non-zero exit is returned, the caller knows which codes are fine. */
	async run(args: string[], stdin?: string): Promise<ProcessResult> {
		try {
			return await this.runner.run(this.program, args, stdin === undefined ? undefined : { stdin });
		} catch (error) {
			throw new Error(
				`Cannot run "${this.commandText(args)}": ${getBareErrorMessage(error)}. Fix: install the ${this.program} CLI and check "${this.program} --version".`,
				{ cause: error },
			);
		}
	}

	commandText(args: string[]): string {
		return [this.program, ...args].join(' ');
	}

	/** Error for an exit code the caller does not accept; carries the stderr and a Fix. */
	failure(args: string[], result: ProcessResult): Error {
		const stderr = result.stderr.trim();
		const exit = result.exitCode === null ? 'was killed by a signal' : `exited with code ${result.exitCode}`;
		const fix = /Fix:/.test(stderr) ? '' : ' Fix: run the command by hand to see the cause.';
		return new Error(`"${this.commandText(args)}" ${exit}: ${stderr === '' ? '(no stderr)' : stderr}${fix}`);
	}
}
