import type { ProcessResult, ProcessRunner, ProcessRunOptions } from '../../cli/commands/NodeProcessRunner.js';

export interface RecordedRun {
	program: string;
	args: string[];
	stdin: string | undefined;
}

/** Fake runner: answers are consumed in order; an Error answer is a rejection. Running with no answer left throws. */
export class FakeProcessRunner implements ProcessRunner {
	readonly runs: RecordedRun[] = [];
	private readonly answers: Array<ProcessResult | Error> = [];

	answer(exitCode: number | null, stdout = '', stderr = ''): this {
		this.answers.push({ exitCode, stdout, stderr });
		return this;
	}

	reject(error: Error): this {
		this.answers.push(error);
		return this;
	}

	async run(program: string, args: string[], options?: ProcessRunOptions): Promise<ProcessResult> {
		this.runs.push({ program, args, stdin: options?.stdin });
		const answer = this.answers.shift();
		if (answer === undefined) {
			throw new Error(`FakeProcessRunner has no answer left for: ${program} ${args.join(' ')}`);
		}
		if (answer instanceof Error) {
			throw answer;
		}
		return answer;
	}
}
