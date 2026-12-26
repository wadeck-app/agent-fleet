import { WORKER_APPLY_SCHEMAS } from '../requests/WorkerRegistrationApplier.js';

/** The alias name: `<@flow-apply>` in a command text, defined on each machine by `machine admin alias` (docs/flow-distribute.md). */
export const ALIAS_NAME = 'flow-apply';

/** The apply format this flow-cli proposes. Upgrade rule: update flow on EVERY machine before a higher number is proposed. */
export const PROPOSED_APPLY_SCHEMA = 1;

/** Machine name as `flow worker apply` accepts it. */
export const MACHINE_NAME = /^[A-Za-z0-9._-]{1,128}$/;

/** Largest register body, in bytes: the typed allow entry declares `4k`. */
export const REGISTER_STDIN_MAX = '4k';

if (!WORKER_APPLY_SCHEMAS.includes(PROPOSED_APPLY_SCHEMA)) {
	throw new Error(`The distribute plugin proposes schema ${String(PROPOSED_APPLY_SCHEMA)} that the worker applier does not know (${WORKER_APPLY_SCHEMAS.join(', ')}).`);
}

/**
 * The replicated command texts of the plugin, one per operation (CMD-1). The alias text already ends with `distribute apply`, so the
 * words after `<@flow-apply>` are the operation and its typed flags. The registration travels on stdin, never in the text.
 */
export class DistributeCommands {
	/** @throws Error when `machine` is not a name `flow worker apply` accepts. */
	static registerWords(machine: string): string[] {
		return [`<@${ALIAS_NAME}>`, 'register', ...DistributeCommands.flags(machine), '--stdin'];
	}

	/** @throws Error when `machine` is not a name `flow worker apply` accepts. */
	static unregisterWords(machine: string): string[] {
		return [`<@${ALIAS_NAME}>`, 'unregister', ...DistributeCommands.flags(machine)];
	}

	/** The typed template of the allow entry of `register`. */
	static registerTemplate(): string {
		return `<@${ALIAS_NAME}> register --machine <m:name(dot)> --schema ${String(PROPOSED_APPLY_SCHEMA)} --stdin`;
	}

	static unregisterTemplate(): string {
		return `<@${ALIAS_NAME}> unregister --machine <m:name(dot)> --schema ${String(PROPOSED_APPLY_SCHEMA)}`;
	}

	private static flags(machine: string): string[] {
		if (!MACHINE_NAME.test(machine)) {
			throw new Error(
				`The machine name ${JSON.stringify(machine)} cannot be replicated: only letters, digits, ".", "_" and "-" are accepted (128 characters at most). Fix: set requests.workerName in config.yml to the name of this machine as known by "machine".`
			);
		}
		return ['--machine', machine, '--schema', String(PROPOSED_APPLY_SCHEMA)];
	}
}
