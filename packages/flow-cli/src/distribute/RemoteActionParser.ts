import { type RemoteAction, RemoteUsageError } from './RemoteCommandLine.js';

/** What each unsupported command is refused for. */
const UNSUPPORTED_REASONS: Record<string, string> = {
	start: 'it starts a daemon on the target, a lifecycle action that is not exposed through the machine allow list',
	stop: 'it stops the daemon of the target and every run in progress',
	prune: 'it deletes execution records on the target, an irreversible change',
};

const SUPPORTED_ACTIONS = 'status, history, show, versions, run';

interface OptionSpec {
	/** Name used in the parsed result. */
	key: string;
	/** Flags that select it. */
	flags: readonly string[];
	/** A flag without value. */
	boolean?: boolean;
	repeatable?: boolean;
}

const HISTORY_OPTIONS: readonly OptionSpec[] = [
	{ key: 'limit', flags: ['-n', '--limit'] },
	{ key: 'offset', flags: ['--offset'] },
	{ key: 'status', flags: ['--status'] },
	{ key: 'flow', flags: ['--flow'] },
	{ key: 'id', flags: ['--id'] },
];

const RUN_OPTIONS: readonly OptionSpec[] = [
	{ key: 'inputs', flags: ['-i', '--input'], repeatable: true },
	{ key: 'project', flags: ['-p', '--project'] },
	{ key: 'wait', flags: ['--wait'], boolean: true },
	{ key: 'timeout', flags: ['--timeout'] },
];

interface ParsedTokens {
	positionals: string[];
	values: Map<string, string[]>;
}

/** Reads the tokens that follow `flow remote <machine>` into a raw (unvalidated) action; values are checked by RemoteCommandLine. */
export class RemoteActionParser {
	static parse(action: string, tokens: string[]): RemoteAction {
		switch (action) {
			case 'status': {
				RemoteActionParser.tokens(action, tokens, [], 0);
				return { kind: 'status' };
			}
			case 'history': {
				const parsed = RemoteActionParser.tokens(action, tokens, HISTORY_OPTIONS, 0);
				return {
					kind: 'history',
					...RemoteActionParser.optional(parsed, 'limit'),
					...RemoteActionParser.optional(parsed, 'offset'),
					...RemoteActionParser.optional(parsed, 'status'),
					...RemoteActionParser.optional(parsed, 'flow'),
					...RemoteActionParser.optional(parsed, 'id'),
				};
			}
			case 'show':
			case 'versions': {
				const parsed = RemoteActionParser.tokens(action, tokens, [], 1);
				return { kind: action, flowId: parsed.positionals[0] };
			}
			case 'run': {
				const parsed = RemoteActionParser.tokens(action, tokens, RUN_OPTIONS, 1);
				return {
					kind: 'run',
					ref: parsed.positionals[0],
					inputs: parsed.values.get('inputs') ?? [],
					wait: parsed.values.has('wait'),
					...RemoteActionParser.optional(parsed, 'project'),
					...RemoteActionParser.optional(parsed, 'timeout'),
				};
			}
			default: {
				const reason = UNSUPPORTED_REASONS[action];
				if (reason !== undefined) {
					throw new RemoteUsageError(
						`flow remote does not support "${action}": ${reason}. Run it on the target itself. Supported: ${SUPPORTED_ACTIONS}.`
					);
				}
				throw new RemoteUsageError(`Unknown remote command "${action}". Supported: ${SUPPORTED_ACTIONS}.`);
			}
		}
	}

	private static optional<K extends string>(parsed: ParsedTokens, key: K): { [P in K]?: string } {
		const values = parsed.values.get(key);
		return values === undefined ? {} : ({ [key]: values[0] } as { [P in K]: string });
	}

	private static tokens(
		action: string,
		tokens: string[],
		specs: readonly OptionSpec[],
		positionalCount: number
	): ParsedTokens {
		const positionals: string[] = [];
		const values = new Map<string, string[]>();
		for (let index = 0; index < tokens.length; index++) {
			const token = tokens[index];
			const spec = token.startsWith('-') ? specs.find(candidate => candidate.flags.includes(token)) : undefined;
			if (token.startsWith('-') && spec === undefined) {
				const allowed = specs.flatMap(candidate => candidate.flags);
				throw new RemoteUsageError(
					`"${token}" is not an option of "flow remote <machine> ${action}"` +
						(allowed.length === 0 ? ' (it takes none).' : `. Allowed: ${allowed.join(', ')}.`)
				);
			}
			if (spec === undefined) {
				positionals.push(token);
				continue;
			}
			if (values.has(spec.key) && spec.repeatable !== true) {
				throw new RemoteUsageError(`${token} is given twice for "${action}"; pass it once.`);
			}
			if (spec.boolean === true) {
				values.set(spec.key, ['true']);
				continue;
			}
			const value = tokens[index + 1];
			if (value === undefined) {
				throw new RemoteUsageError(`${token} needs a value.`);
			}
			index++;
			values.set(spec.key, [...(values.get(spec.key) ?? []), value]);
		}
		if (positionals.length !== positionalCount) {
			throw new RemoteUsageError(
				positionalCount === 0
					? `"${action}" takes no argument, got "${positionals.join(' ')}".`
					: `"${action}" takes exactly ${positionalCount} argument (<flowId>${action === 'run' ? '[@x.y.z]' : ''}), got ${positionals.length}.`
			);
		}
		return { positionals, values };
	}
}
