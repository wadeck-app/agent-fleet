import type { ProcessResult, ProcessRunner } from '../cli/commands/NodeProcessRunner.js';

/** The one external program of the carrier: `machine`, started through an injected runner. */
export class MachineCli {
	constructor(
		private readonly runner: ProcessRunner,
		private readonly program = 'machine',
	) {}

	/** Rejects when the program cannot be started; a non-zero exit is returned, the caller knows which codes are fine. */
	async run(args: string[], stdin?: string): Promise<ProcessResult> {
		try {
			return await this.runner.run(this.program, args, stdin === undefined ? undefined : { stdin });
		} catch (error) {
			throw new Error(
				`Cannot run "${this.commandText(args)}": ${error instanceof Error ? error.message : String(error)}. Fix: install the machine CLI and check "${this.program} --version".`,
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
