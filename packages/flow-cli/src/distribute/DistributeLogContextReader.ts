import { CARRIER_LOG_ENVIRONMENT } from './CarrierCli.js';
import { DistributeRefusal } from './DistributeRefusal.js';

/**
 * What `machine distribute` tells the command it runs for a log entry: environment variables, never part of the replicated text
 * (machine: tool-applier-contract.md, section 9). This class is the ONLY reader of `MACHINE_LOG_*` in flow (guarded by
 * `LogContextOnlyInDistribute.test.ts`): everything below this plugin receives plain flags.
 */
export interface DistributeLogContext {
	/** MACHINE_LOG_PROPOSAL_ID: the id of the decided command, the same on every machine. */
	proposalId: string;
	/** MACHINE_LOG_AT (epoch seconds) as an ISO 8601 UTC date: the date set by the proposer, not a certified clock. */
	at: string;
	/** MACHINE_LOG_PROPOSER: the authenticated proposer. */
	proposer: string | undefined;
	/** MACHINE_LOG_SELF: this machine. */
	self: string | undefined;
}

const WHERE = 'This command is meant to be run by `machine distribute` (the alias <@flow-apply> of the replicated log), which sets MACHINE_LOG_*; it cannot be run by hand.';

function required(env: NodeJS.ProcessEnv, name: string): string {
	const value = env[name];
	if (value === undefined || value === '') {
		throw new DistributeRefusal(`${name} is not set. ${WHERE}`);
	}
	return value;
}

function optional(env: NodeJS.ProcessEnv, name: string): string | undefined {
	const value = env[name];
	return value === undefined || value === '' ? undefined : value;
}

export class DistributeLogContextReader {
	/**
	 * Never guesses: a missing or malformed variable is a refusal naming it. MACHINE_LOG_ORIGIN is never read (not authenticated).
	 * @throws DistributeRefusal
	 */
	static read(env: NodeJS.ProcessEnv): DistributeLogContext {
		const proposalId = required(env, CARRIER_LOG_ENVIRONMENT.proposalId);
		const seconds = required(env, CARRIER_LOG_ENVIRONMENT.at);
		if (!/^\d{1,12}$/.test(seconds) || Number(seconds) === 0) {
			throw new DistributeRefusal(`${CARRIER_LOG_ENVIRONMENT.at} is ${JSON.stringify(seconds.slice(0, 40))}, epoch seconds (a whole number above 0) were expected. ${WHERE}`);
		}
		return {
			proposalId,
			at: new Date(Number(seconds) * 1000).toISOString(),
			proposer: optional(env, CARRIER_LOG_ENVIRONMENT.proposer),
			self: optional(env, CARRIER_LOG_ENVIRONMENT.self),
		};
	}
}
