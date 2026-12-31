import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import type { WorkerApplyResult } from '../requests/WorkerRegistrationApplier.js';
import { WORKER_APPLY_EXIT, WORKER_APPLY_SCHEMAS } from '../requests/WorkerRegistrationApplier.js';
import type { WorkerApplyRequest } from '../requests/WorkerRegistrationApplier.js';
import { DISTRIBUTE_EXIT, DistributeRefusal, DistributeUnsupported } from './DistributeRefusal.js';
import { CARRIER_LOG_ENVIRONMENT } from './CarrierCli.js';
import { DistributeLogContextReader } from './DistributeLogContextReader.js';

export interface DistributeApplierDeps {
	env: NodeJS.ProcessEnv;
	/** The whole standard input (the replicated body). Called only when `--stdin` is in the command. */
	readStdin: () => string;
	/** The generic `flow worker apply`, in this process. */
	apply: (request: WorkerApplyRequest) => Promise<WorkerApplyResult>;
}

export interface DistributeApplyOutcome {
	/** What `machine distribute` reads: 0 done, 10 refused, 75 unsupported, anything else failed. */
	exitCode: number;
	/** One line: a note when exit 0, cause and fix otherwise. */
	message: string;
}

interface ParsedWords {
	operation: string;
	machine: string | undefined;
	schema: string | undefined;
	stdin: boolean;
}

/**
 * `flow distribute apply <operation> --machine <name> --schema <n> [--stdin]`: the command `<@flow-apply>` expands to on every machine. The ONLY place
 * that maps the context of `machine distribute` (MACHINE_LOG_*) onto the plain flags of the generic `flow worker apply`
 * (id -> --entry, date -> --at, proposer -> --by); it decides nothing about the directory itself (LAYER-2, LAYER-3).
 */
export class DistributeApplier {
	constructor(private readonly deps: DistributeApplierDeps) {}

	async run(words: readonly string[]): Promise<DistributeApplyOutcome> {
		try {
			// First: a schema this flow does not know is "unsupported", whatever else a newer flow added to the command.
			DistributeApplier.checkSchemaKnown(words);
			const parsed = DistributeApplier.parse(words);
			const context = DistributeLogContextReader.read(this.deps.env);
			if (context.proposer === undefined) {
				throw new DistributeRefusal(
					`${CARRIER_LOG_ENVIRONMENT.proposer} is not set: the proposer of the entry (the owner of the name) is unknown. This command is meant to be run by \`machine distribute\`; it cannot be run by hand.`
				);
			}
			// Which proposer may change which name is decided by the generic layer from the log alone: the first register binds name -> proposer.
			const result = await this.deps.apply({
				operation: parsed.operation,
				machine: parsed.machine,
				at: context.at,
				schema: parsed.schema,
				entry: context.proposalId,
				by: context.proposer,
				body: parsed.stdin ? this.deps.readStdin() : undefined,
			});
			return { exitCode: DistributeApplier.exitCodeOf(result.exitCode), message: result.message };
		} catch (error) {
			if (error instanceof DistributeRefusal) {
				return { exitCode: DISTRIBUTE_EXIT.refused, message: getBareErrorMessage(error) };
			}
			if (error instanceof DistributeUnsupported) {
				return { exitCode: DISTRIBUTE_EXIT.unsupported, message: getBareErrorMessage(error) };
			}
			return { exitCode: DISTRIBUTE_EXIT.failed, message: getBareErrorMessage(error) };
		}
	}

	/** Generic exit code -> machine's: 3 refused becomes 10, 4 unsupported becomes 75, 0 and 1 are kept. */
	static exitCodeOf(genericExitCode: number): number {
		switch (genericExitCode) {
			case WORKER_APPLY_EXIT.done:
				return DISTRIBUTE_EXIT.done;
			case WORKER_APPLY_EXIT.failed:
				return DISTRIBUTE_EXIT.failed;
			case WORKER_APPLY_EXIT.refused:
				return DISTRIBUTE_EXIT.refused;
			case WORKER_APPLY_EXIT.unsupported:
				return DISTRIBUTE_EXIT.unsupported;
			default:
				throw new Error(`flow worker apply ended with the unknown exit code ${String(genericExitCode)}.`);
		}
	}

	private static checkSchemaKnown(words: readonly string[]): void {
		const at = words.indexOf('--schema');
		const raw = at < 0 ? undefined : words[at + 1];
		if (raw !== undefined && /^[1-9]\d{0,5}$/.test(raw) && !WORKER_APPLY_SCHEMAS.includes(Number(raw))) {
			throw new DistributeUnsupported(
				`this command uses schema ${raw}, this flow-cli knows ${WORKER_APPLY_SCHEMAS.join(', ')}: it was written by a newer flow. Fix: update flow on this machine ("flow cli update"); the command stays in the log until then.`
			);
		}
	}

	private static parse(words: readonly string[]): ParsedWords {
		const [operation, ...flags] = words;
		if (operation !== 'register' && operation !== 'unregister') {
			throw new DistributeRefusal(
				`apply needs "register" or "unregister" (the replicated operations), got ${JSON.stringify(operation === undefined ? '' : operation.slice(0, 40))}.`
			);
		}
		const parsed: ParsedWords = { operation, machine: undefined, schema: undefined, stdin: false };
		for (let index = 0; index < flags.length; index += 1) {
			const flag = flags[index] ?? '';
			if (flag === '--stdin') {
				if (parsed.stdin) {
					throw new DistributeRefusal('--stdin is given twice in a replicated command.');
				}
				parsed.stdin = true;
			} else if (flag === '--machine' || flag === '--schema') {
				const value = flags[index + 1];
				const key = flag === '--machine' ? 'machine' : 'schema';
				if (value === undefined || value.startsWith('--')) {
					throw new DistributeRefusal(`${flag} needs a value in a replicated command.`);
				}
				if (parsed[key] !== undefined) {
					throw new DistributeRefusal(`${flag} is given twice in a replicated command.`);
				}
				parsed[key] = value;
				index += 1;
			} else {
				throw new DistributeRefusal(
					`unexpected argument ${JSON.stringify(flag.slice(0, 40))} in a replicated command (accepted: --machine, --schema, --stdin).`
				);
			}
		}
		if (parsed.machine === undefined) {
			throw new DistributeRefusal('--machine is missing in a replicated command.');
		}
		return parsed;
	}
}
