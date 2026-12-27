import { spawn } from 'node:child_process';

export interface ProcessResult {
	/** Exit code of the process, null when it was killed by a signal. */
	exitCode: number | null;
	stdout: string;
	stderr: string;
}

/** Spawns a program and collects its output; injected so tests never start a real process. */
export interface ProcessRunner {
	/** Rejects with a ProgramNotFoundError when the program cannot be found. */
	run(program: string, args: string[], options?: ProcessRunOptions): Promise<ProcessResult>;
}

export interface ProcessRunOptions {
	/** Text written to the program stdin, then closed. Without it stdin is closed immediately. */
	stdin?: string;
}

export class ProgramNotFoundError extends Error {
	constructor(readonly program: string) {
		super(`Program "${program}" was not found on PATH`);
		this.name = 'ProgramNotFoundError';
	}
}

// Characters that cmd.exe would interpret: refused rather than escaped, the arguments of `machine run` never need them.
const WINDOWS_SHELL_METACHARACTERS = /["%^&|<>()!\r\n]/;
// The alias word of a replicated command (`<@flow>`): `<` and `>` are literal inside the double quotes the runner puts around it, and nothing else is accepted.
const ALIAS_WORD = /^<@[A-Za-z0-9._-]{1,64}>$/;

/**
 * Real runner. On Windows, npm installs `machine` as a `.cmd` shim that cannot be spawned without a shell, so the arguments are
 * handed to cmd.exe: an argument holding a cmd.exe metacharacter is refused (never escaped), and one with a space is double quoted.
 */
export class NodeProcessRunner implements ProcessRunner {
	constructor(private readonly platform: NodeJS.Platform = process.platform) {}

	run(program: string, args: string[], runOptions: ProcessRunOptions = {}): Promise<ProcessResult> {
		const useShell = this.platform === 'win32';
		if (useShell) {
			for (const argument of [program, ...args]) {
				if (!ALIAS_WORD.test(argument) && WINDOWS_SHELL_METACHARACTERS.test(argument)) {
					return Promise.reject(
						new Error(
							`Argument ${JSON.stringify(argument)} holds a character cmd.exe interprets; it is not passed to ${program}.`
						)
					);
				}
			}
		}
		const finalArgs = useShell ? args.map(argument => (/\s/.test(argument) || ALIAS_WORD.test(argument) ? `"${argument}"` : argument)) : args;
		return new Promise((resolve, reject) => {
			const stdinMode: 'pipe' | 'ignore' = runOptions.stdin === undefined ? 'ignore' : 'pipe';
			const options: { windowsHide: true; stdio: ['pipe' | 'ignore', 'pipe', 'pipe'] } = {
				windowsHide: true,
				stdio: [stdinMode, 'pipe', 'pipe'],
			};
			// One command line for cmd.exe (arguments were checked and quoted above), so node does not warn about unescaped shell arguments.
			const child = useShell
				? spawn([/\s/.test(program) ? `"${program}"` : program, ...finalArgs].join(' '), {
						...options,
						shell: true,
						windowsHide: true,
					})
				: spawn(program, finalArgs, { ...options, windowsHide: true });
			if (runOptions.stdin !== undefined) {
				// A program that exits before reading everything breaks the pipe: its exit code and stderr (reported below) tell why.
				child.stdin?.on('error', () => undefined);
				child.stdin?.end(runOptions.stdin);
			}
			const out: Buffer[] = [];
			const err: Buffer[] = [];
			// Both streams are 'pipe' in the options above; the union stdio type only makes them nullable for the compiler.
			child.stdout?.on('data', (chunk: Buffer) => out.push(chunk));
			child.stderr?.on('data', (chunk: Buffer) => err.push(chunk));
			child.on('error', (error: NodeJS.ErrnoException) => {
				reject(error.code === 'ENOENT' ? new ProgramNotFoundError(program) : error);
			});
			child.on('close', exitCode => {
				const stderr = Buffer.concat(err).toString('utf8');
				// cmd.exe answers a localized "is not recognized" message (English, or the translation matched below), exit 1, instead of ENOENT for a missing program.
				if (useShell && exitCode === 1 && out.length === 0 && /not recognized|pas reconnu/i.test(stderr)) {
					reject(new ProgramNotFoundError(program));
					return;
				}
				resolve({ exitCode, stdout: Buffer.concat(out).toString('utf8'), stderr });
			});
		});
	}
}
