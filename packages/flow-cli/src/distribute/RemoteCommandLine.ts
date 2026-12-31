import { CARRIER_ARGS } from './CarrierCli.js';

/** Shells `machine run --shell` accepts. */
export const REMOTE_SHELLS = ['sh', 'bash', 'cmd', 'ps'] as const;
export type RemoteShell = (typeof REMOTE_SHELLS)[number];

/** Values of `flow history --status`. */
export const REMOTE_HISTORY_STATUSES = ['completed', 'failed', 'running', 'queued'] as const;

/** The machine caps a command line at 2048 characters. */
export const REMOTE_MAX_COMMAND_LENGTH = 2048;

/** Raw (unvalidated) request: every value is the string the user typed. */
export type RemoteAction =
	| { kind: 'status' }
	| { kind: 'history'; limit?: string; offset?: string; status?: string; flow?: string; id?: string }
	| { kind: 'show'; flowId: string }
	| { kind: 'versions'; flowId: string }
	| { kind: 'run'; ref: string; inputs: string[]; project?: string; wait: boolean; timeout?: string };

export interface RemoteRequest {
	machine: string;
	shell?: string;
	action: RemoteAction;
}

/** What to hand to the `machine` binary, and what the answer is about (drives the truncation advice). */
export interface RemoteInvocation {
	/** Arguments of `machine`, the command string being the last one (after `--`). */
	carrierArgs: string[];
	/** The single command string, matched byte-exact by the allow entries of the target. */
	command: string;
	kind: RemoteAction['kind'];
}

/** A value that is not accepted: a usage problem, exit code 2. */
export class RemoteUsageError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'RemoteUsageError';
	}
}

const NAME_CHARSET = '[A-Za-z0-9_][A-Za-z0-9_-]*, inner dots allowed, at most 64 characters';
// Mirrors the `name(dot)` type of the machine typed parameters (typed-parameters.md): no leading '-', no '..', no leading or trailing '.'.
const NAME_PATTERN = /^[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?$/;
const MAX_NAME_LENGTH = 64;
const INT_PATTERN = /^(?:0|[1-9][0-9]{0,9})$/;
const MAX_INT = 2147483647;
const DURATION_PATTERN = /^([1-9][0-9]{0,9})([smhd])$/;
const MAX_DURATION_SECONDS = 365 * 24 * 3600;
const DURATION_UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
const HEXID_PATTERN = /^[0-9a-f]{1,64}$/;
const VERSION_PATTERN = /^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$/;
const INPUT_KEY_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/;

/**
 * Builds the one command string sent through `machine run` and validates every value against the restricted charsets of the
 * machine typed parameters BEFORE anything is spawned. A bad value is refused with its name and the allowed charset: it is never
 * quoted or escaped to make it pass, because the allow entries of the target match the string byte-exact.
 *
 * Option order is fixed (the order of the grammar in `flow remote --help`) so one allow entry matches every call:
 *   flow status
 *   flow history --json [-n N] [--offset N] [--status S] [--flow F] [--id H]
 *   flow show <flowId> --json
 *   flow versions <flowId>
 *   flow run <ref> [-i k=v ...] [-p P] [--wait] [--timeout D] --json
 */
export class RemoteCommandLine {
	static build(request: RemoteRequest): RemoteInvocation {
		const machine = RemoteCommandLine.machineReference(request.machine);
		const shell = request.shell === undefined ? undefined : RemoteCommandLine.shell(request.shell);
		const command = RemoteCommandLine.command(request.action);
		if (command.length > REMOTE_MAX_COMMAND_LENGTH) {
			throw new RemoteUsageError(
				`The command is ${command.length} characters, above the ${REMOTE_MAX_COMMAND_LENGTH} the machine accepts: use shorter values.`
			);
		}
		const carrierArgs = CARRIER_ARGS.runRemote(machine, shell, command);
		return { carrierArgs, command, kind: request.action.kind };
	}

	private static command(action: RemoteAction): string {
		switch (action.kind) {
			case 'status':
				return 'flow status';
			case 'history':
				return RemoteCommandLine.history(action);
			case 'show':
				return `flow show ${RemoteCommandLine.name('flowId', action.flowId)} --json`;
			case 'versions':
				return `flow versions ${RemoteCommandLine.name('flowId', action.flowId)}`;
			case 'run':
				return RemoteCommandLine.run(action);
		}
	}

	private static history(action: Extract<RemoteAction, { kind: 'history' }>): string {
		const parts = ['flow', 'history', '--json'];
		if (action.limit !== undefined) {
			parts.push('-n', RemoteCommandLine.int('-n', action.limit));
		}
		if (action.offset !== undefined) {
			parts.push('--offset', RemoteCommandLine.int('--offset', action.offset));
		}
		if (action.status !== undefined) {
			parts.push('--status', RemoteCommandLine.enumeration('--status', action.status, REMOTE_HISTORY_STATUSES));
		}
		if (action.flow !== undefined) {
			parts.push('--flow', RemoteCommandLine.name('--flow', action.flow));
		}
		if (action.id !== undefined) {
			parts.push('--id', RemoteCommandLine.hexid('--id', action.id));
		}
		return parts.join(' ');
	}

	private static run(action: Extract<RemoteAction, { kind: 'run' }>): string {
		const parts = ['flow', 'run', RemoteCommandLine.flowReference(action.ref)];
		for (const input of action.inputs) {
			parts.push('-i', RemoteCommandLine.input(input));
		}
		if (action.project !== undefined) {
			parts.push('-p', RemoteCommandLine.name('-p', action.project));
		}
		if (action.timeout !== undefined && !action.wait) {
			throw new RemoteUsageError('--timeout only applies with --wait: add --wait, or drop --timeout.');
		}
		if (action.wait) {
			parts.push('--wait');
		}
		if (action.timeout !== undefined) {
			parts.push('--timeout', RemoteCommandLine.duration('--timeout', action.timeout));
		}
		parts.push('--json');
		return parts.join(' ');
	}

	// The machine reference is an argument of `machine`, not part of the command string: it is spawned without a shell word split, but a leading '-' would be read as an option.
	private static machineReference(value: string): string {
		if (!/^[A-Za-z0-9_.:@][A-Za-z0-9_.:@-]*$/.test(value)) {
			throw new RemoteUsageError(
				`Machine "${value}" is not a valid machine reference: use the name, id or alias shown by "machine list" (characters A-Z a-z 0-9 _ . : @ -, not starting with '-').`
			);
		}
		return value;
	}

	private static shell(value: string): RemoteShell {
		return RemoteCommandLine.enumeration('--shell', value, REMOTE_SHELLS);
	}

	/** Validates a name (flow id, project, ...) against the `name(dot)` type of the machine; throws a RemoteUsageError naming the label. */
	static name(label: string, value: string): string {
		if (value.length > MAX_NAME_LENGTH || !NAME_PATTERN.test(value) || value.includes('..')) {
			throw RemoteCommandLine.refusal(label, value, NAME_CHARSET);
		}
		return value;
	}

	private static flowReference(value: string): string {
		const at = value.indexOf('@');
		if (at === -1) {
			return RemoteCommandLine.name('flow reference', value);
		}
		const id = value.slice(0, at);
		const version = value.slice(at + 1);
		if (!VERSION_PATTERN.test(version)) {
			throw RemoteCommandLine.refusal('flow version (after @)', version, 'x.y.z with digits only, e.g. 1.2.3');
		}
		return `${RemoteCommandLine.name('flow id (before @)', id)}@${version}`;
	}

	private static int(label: string, value: string): string {
		if (!INT_PATTERN.test(value) || Number(value) > MAX_INT) {
			throw RemoteCommandLine.refusal(label, value, `digits only, 0 to ${MAX_INT}, no sign and no leading zero`);
		}
		return value;
	}

	private static hexid(label: string, value: string): string {
		if (!HEXID_PATTERN.test(value)) {
			throw RemoteCommandLine.refusal(label, value, 'lower-case hexadecimal [0-9a-f], 1 to 64 characters');
		}
		return value;
	}

	private static duration(label: string, value: string): string {
		const match = DURATION_PATTERN.exec(value);
		if (match === null || Number(match[1]) * DURATION_UNIT_SECONDS[match[2]] > MAX_DURATION_SECONDS) {
			throw RemoteCommandLine.refusal(
				label,
				value,
				'digits then one unit s, m, h or d (e.g. 30s, 10m), 365 days at most'
			);
		}
		return value;
	}

	private static enumeration<T extends string>(label: string, value: string, allowed: readonly T[]): T {
		const found = allowed.find(candidate => candidate === value);
		if (found === undefined) {
			throw RemoteCommandLine.refusal(label, value, `one of ${allowed.join(', ')}`);
		}
		return found;
	}

	// An input is key=value: the key is a name, the value uses the `name(dot)` charset (the machine has no free-text type, '=' and spaces are never accepted in a value).
	private static input(value: string): string {
		const equals = value.indexOf('=');
		if (equals === -1) {
			throw RemoteCommandLine.refusal('-i', value, 'key=value');
		}
		const key = value.slice(0, equals);
		const text = value.slice(equals + 1);
		if (!INPUT_KEY_PATTERN.test(key)) {
			throw RemoteCommandLine.refusal('-i key', key, '[A-Za-z0-9_][A-Za-z0-9_-]*, at most 64 characters');
		}
		if (text.length > MAX_NAME_LENGTH || !NAME_PATTERN.test(text) || text.includes('..')) {
			throw RemoteCommandLine.refusal(`-i value of "${key}"`, text, NAME_CHARSET);
		}
		return `${key}=${text}`;
	}

	private static refusal(label: string, value: string, charset: string): RemoteUsageError {
		return new RemoteUsageError(
			`${label}: "${value}" is not accepted. Allowed: ${charset}. The value is never quoted or escaped: the allow entries of the target match the command byte-exact.`
		);
	}
}
