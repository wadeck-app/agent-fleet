import { createHash } from 'node:crypto';

import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import type { AnnouncementStateStore } from '../requests/AnnouncementStateStore.js';
import { CARRIER_ARGS, type CarrierCli } from './CarrierCli.js';
import type { BroadcastOutcome, RegistrationBroadcast } from '../requests/RegistrationBroadcast.js';
import type { RequestLog } from '../requests/RequestWorkerLoop.js';
import { type WorkerRegistration, WorkerDocuments } from '../requests/WorkerDocuments.js';
import { DistributeCommands } from './DistributeCommands.js';

/**
 * Proposes the registration of this machine to the replicated log: ONE `machine distribute --stdin -- <@flow-apply> register ...` (the body is the
 * registration, the date and the machine come from the log entry). Every machine applies it with `flow distribute apply`, so the worker
 * directory is the same everywhere (docs/flow-distribute.md).
 *
 * Proposes only when the content changed since the last accepted proposal (kept in the state store), so a restart does not fill the log.
 * `machine distribute` answers "done (entry n)" or "queued as <id>" (accepted); any other exit-0 text (e.g. "refused by the tool") and exit 1 are
 * thrown with the cause and a fix, and nothing is saved.
 */
export class DistributeRegistrationBroadcast implements RegistrationBroadcast {
	constructor(
		private readonly carrier: CarrierCli,
		private readonly state: AnnouncementStateStore,
		private readonly log: RequestLog,
		private readonly now: () => Date
	) {}

	/** @throws Error when the machine name cannot be replicated, `machine` cannot be run, or it refuses the proposal; the next call retries. */
	async send(registration: WorkerRegistration): Promise<BroadcastOutcome> {
		const contentHash = createHash('sha256').update(WorkerDocuments.registrationContent(registration)).digest('hex');
		if ((await this.state.load())?.contentHash === contentHash) {
			return { complete: true };
		}
		const body = JSON.stringify({ version: registration.version, flows: registration.flows });
		const args = CARRIER_ARGS.propose(DistributeCommands.registerWords(registration.machine), true);
		const answer = await this.propose(args, body);
		// Saved only after machine accepted it: a failure is proposed again by the next call.
		await this.state.save({ contentHash, proposedAt: this.now().toISOString() });
		this.log('info', `Proposed the registration of ${registration.machine} to the replicated log: ${answer}`);
		return { complete: true };
	}

	/** Best effort: the caller logs a rejection. The saved content is forgotten so the next start registers again. */
	async withdraw(machine: string): Promise<void> {
		// No body: the unregister entry declares no input, so no --stdin.
		const answer = await this.propose(CARRIER_ARGS.propose(DistributeCommands.unregisterWords(machine), false));
		await this.state.clear();
		this.log('info', `Proposed the unregister of ${machine} to the replicated log: ${answer}`);
	}

	/**
	 * Exit 0 does not mean applied: `machine distribute` also answers `done (entry 32): refused by the tool: [fail] ...` when the entry is in the log
	 * but the applier refused it on this node. Only a plain `done (entry n)` or `queued as <id>; ...` is accepted; anything else is thrown with
	 * machine's own words, so nothing is saved and the next call proposes again.
	 */
	private acceptedAnswer(args: string[], answer: string): string {
		// Real answers (seen on mac-m2): "done (entry 151)\nnote: [ok] registered ...", "pending: decided at slot 153, applying here\nqueued as <id>; ...".
		// The refusal is on the first line itself ("done (entry 32): refused by the tool: ..."), so it never matches.
		if (/^done \(entry \d+\)$/m.test(answer.split('\n')[0] ?? '') || /^queued as \S+/m.test(answer)) {
			return answer;
		}
		const shown = answer === '' ? '(machine printed nothing)' : answer;
		const fix = /refused by the tool/.test(answer)
			? 'the entry is in the replicated log but the registration was refused on this machine; read the cause above (a name can only be changed by the machine that registered it first), then check "flow distribute check" (docs/flow-distribute.md)'
			: 'check the state with "machine distribute status" and "flow distribute check" (docs/flow-distribute.md)';
		throw new Error(`"${this.carrier.commandText(args)}" was not applied: ${shown}. Fix: ${fix}.`);
	}

	/** @returns what machine printed (`done (entry n)` or `queued as <id>; ...`). */
	private async propose(args: string[], stdin?: string): Promise<string> {
		const outcome = await this.carrier.run(args, stdin);
		if (outcome.exitCode === 0) {
			return this.acceptedAnswer(args, outcome.stdout.trim());
		}
		const failure = this.carrier.failure(args, outcome);
		// machine's own cause and fix (daemon not running, not allowed on a peer, ...) are kept as they are.
		if (/Fix:/.test(outcome.stderr)) {
			throw failure;
		}
		const cause = getBareErrorMessage(failure).replace(/ Fix: run the command by hand to see the cause\.$/, '');
		const fix =
			outcome.exitCode === 2
				? 'the installed machine does not accept these arguments: update it ("machine cli update"), see docs/flow-distribute.md'
				: 'check that the machine daemon runs ("machine status") and that the alias <@flow-apply> and the allow-set are signed on every machine ("flow distribute check", docs/flow-distribute.md)';
		throw new Error(`${cause} Fix: ${fix}.`);
	}
}
