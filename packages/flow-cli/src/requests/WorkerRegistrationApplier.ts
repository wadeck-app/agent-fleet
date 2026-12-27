import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import type { WorkerDirectoryStore } from './WorkerDirectoryStore.js';
import { REGISTRATION_BODY_MAX_BYTES, WorkerDocumentParser } from './WorkerDocumentParser.js';
import { type WorkerRegistration, WorkerDocuments } from './WorkerDocuments.js';

/** The apply formats this flow-cli knows. A command with another number is refused as unsupported: the fix is to update flow here. */
export const WORKER_APPLY_SCHEMAS: readonly number[] = [1];

/** Exit codes of `flow worker apply`: 0 done (also "nothing to do"), 1 failed, 3 refused (the same verdict on every node), 4 unsupported schema. */
export const WORKER_APPLY_EXIT = { done: 0, failed: 1, refused: 3, unsupported: 4 } as const;
export type WorkerApplyExitCode = (typeof WORKER_APPLY_EXIT)[keyof typeof WORKER_APPLY_EXIT];

/** The values of `flow worker apply <operation> ...`, as given (not yet validated). */
export interface WorkerApplyRequest {
	operation: string;
	machine: string | undefined;
	/** ISO 8601 UTC date of the replicated entry. */
	at: string | undefined;
	schema: string | undefined;
	/** Id of the replicated entry, the same on every node. */
	entry: string | undefined;
	/** Opaque identity of whoever proposed the entry (the same on every node). The first register of a name binds it to this identity. */
	by: string | undefined;
	/** What stdin held; undefined when `--stdin` was not given. */
	body: string | undefined;
}

export interface WorkerApplyResult {
	exitCode: WorkerApplyExitCode;
	/** One line for the operator or the machine log; for a refusal or a failure it holds the cause and the fix. */
	message: string;
}

const MACHINE_NAME = /^[A-Za-z0-9._-]{1,128}$/;
const ENTRY_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const BY_ID = /^[A-Za-z0-9._-]{1,128}$/;
const SCHEMA_NUMBER = /^[1-9]\d{0,5}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

class Refusal extends Error {
	constructor(
		message: string,
		readonly exitCode: WorkerApplyExitCode = WORKER_APPLY_EXIT.refused
	) {
		super(message);
	}
}

/**
 * The pure applier of the worker directory (docs/flow-worker-directory.md): every value comes from the command, never from a clock or an
 * environment, so replaying the entries of the log in the same order gives the same directory on every machine.
 *
 * Per machine the newest event (by `--at`) wins; an unregister beats a register of the same date; two registers of the same date keep the
 * greater content. The result does not depend on the order the entries arrive in, and a replayed entry is a no-op: nothing is journaled.
 *
 * Ownership: the first applied register (or unregister) of a name records its `--by`; any later command on that name with another `--by` is
 * refused, whatever the dates. The verdict derives from the directory only, so it is the same on every node replaying the same log order.
 * Entries written before `--by` existed carry none: they are unbound and bind at the next applied command.
 */
export class WorkerRegistrationApplier {
	constructor(private readonly store: WorkerDirectoryStore) {}

	/** Never throws: a refusal, an unsupported schema and a store failure each have their exit code and a message with a fix. */
	async apply(request: WorkerApplyRequest): Promise<WorkerApplyResult> {
		try {
			return await this.run(request);
		} catch (error) {
			if (error instanceof Refusal) {
				return { exitCode: error.exitCode, message: getBareErrorMessage(error) };
			}
			const cause = getBareErrorMessage(error);
			return { exitCode: WORKER_APPLY_EXIT.failed, message: `the worker directory could not be updated: ${cause}. Fix: check that the flow config directory is writable; the entry stays in the log and is applied again.` };
		}
	}

	private async run(request: WorkerApplyRequest): Promise<WorkerApplyResult> {
		if (request.operation !== 'register' && request.operation !== 'unregister') {
			throw new Refusal(`unknown operation ${JSON.stringify(request.operation.slice(0, 40))}: expected register or unregister.`);
		}
		// Before anything else is read: a format this flow-cli does not know is never guessed at.
		this.checkSchema(request.schema);
		const machine = WorkerRegistrationApplier.value(request.machine, MACHINE_NAME, '--machine', 'a machine name of letters, digits, ".", "_" and "-" (128 characters at most)');
		const at = WorkerRegistrationApplier.value(request.at, ISO_UTC, '--at', 'an ISO 8601 UTC date such as 2026-12-25T11:00:00Z');
		if (Number.isNaN(Date.parse(at))) {
			throw new Refusal(`--at ${JSON.stringify(at)} is not a real date.`);
		}
		const entry = WorkerRegistrationApplier.value(request.entry, ENTRY_ID, '--entry', 'the id of the replicated entry (letters, digits, ".", "_", ":" and "-", 128 characters at most)');

		const by = WorkerRegistrationApplier.value(request.by, BY_ID, '--by', 'the identity of the proposer (letters, digits, ".", "_" and "-", 128 characters at most)');

		if (request.operation === 'unregister') {
			if (request.body !== undefined) {
				throw new Refusal('unregister takes no stdin: --stdin is not accepted.');
			}
			return this.unregister(machine, at, entry, by);
		}
		if (request.body === undefined) {
			throw new Refusal(`register takes its registration as JSON on stdin (at most ${String(REGISTRATION_BODY_MAX_BYTES)} bytes): --stdin is missing.`);
		}
		let registration: WorkerRegistration;
		try {
			const body = WorkerDocumentParser.registrationBody(request.body);
			registration = WorkerDocuments.registration({ machine, version: body.version, flows: body.flows, registeredAt: at });
		} catch (error) {
			throw new Refusal(`refused: ${getBareErrorMessage(error)}. Fix: propose a registration made by "flow" itself (requests.enabled on the worker).`);
		}
		return this.register(registration, entry, by);
	}

	/** Refuses when the name is already bound to another identity (by its registration or its removal mark). */
	private static checkOwner(machine: string, owner: string | undefined, by: string): void {
		if (owner !== undefined && owner !== by) {
			throw new Refusal(`${machine} is registered by ${owner}: only that machine can change it.`);
		}
	}

	private checkSchema(raw: string | undefined): void {
		if (raw === undefined) {
			throw new Refusal(`--schema is missing: a replicated command names the format it was written for (current: ${WORKER_APPLY_SCHEMAS.join(', ')}).`);
		}
		if (!SCHEMA_NUMBER.test(raw)) {
			throw new Refusal(`--schema ${JSON.stringify(raw.slice(0, 40))} is not a schema number (a whole number from 1).`);
		}
		if (!WORKER_APPLY_SCHEMAS.includes(Number(raw))) {
			throw new Refusal(
				`this command uses schema ${raw}, this flow-cli knows ${WORKER_APPLY_SCHEMAS.join(', ')}: it was written by a newer flow. Fix: update flow on this machine ("flow cli update"); the command stays in the log until then.`,
				WORKER_APPLY_EXIT.unsupported
			);
		}
	}

	private static value(raw: string | undefined, pattern: RegExp, flag: string, expected: string): string {
		if (raw === undefined || raw === '') {
			throw new Refusal(`${flag} is missing: expected ${expected}.`);
		}
		if (!pattern.test(raw)) {
			throw new Refusal(`${flag} ${JSON.stringify(raw.slice(0, 60))} is not valid: expected ${expected}.`);
		}
		return raw;
	}

	private async register(registration: WorkerRegistration, entry: string, by: string): Promise<WorkerApplyResult> {
		const { machine, registeredAt } = registration;
		const at = Date.parse(registeredAt);
		const removal = await this.store.getRemoval(machine);
		const kept = await this.store.get(machine);
		WorkerRegistrationApplier.checkOwner(machine, kept?.by ?? removal?.by, by);
		if (removal !== undefined && at <= Date.parse(removal.at)) {
			return WorkerRegistrationApplier.done(`register of ${machine} (${entry}) ignored: the machine was unregistered at ${removal.at}, later than or at ${registeredAt}.`);
		}
		if (kept !== undefined) {
			const keptAt = Date.parse(kept.registration.registeredAt);
			const keptContent = WorkerDocuments.registrationContent(kept.registration);
			const content = WorkerDocuments.registrationContent(registration);
			const newer = at > keptAt;
			if (!newer && at < keptAt) {
				return WorkerRegistrationApplier.done(`register of ${machine} (${entry}) ignored: the one kept is dated ${kept.registration.registeredAt}.`);
			}
			if (content === keptContent && !newer) {
				return WorkerRegistrationApplier.done(`register of ${machine} (${entry}) already applied.`);
			}
			// Same date, other content: the greater content wins, whatever the arrival order.
			if (!newer && content < keptContent) {
				return WorkerRegistrationApplier.done(`register of ${machine} (${entry}) ignored: another registration of the same date wins.`);
			}
		}
		await this.store.put({ machine, registration, entry, by });
		return WorkerRegistrationApplier.done(`registered ${machine} with ${String(registration.flows.length)} flow(s) at ${registeredAt} (${entry}).`);
	}

	private async unregister(machine: string, atText: string, entry: string, by: string): Promise<WorkerApplyResult> {
		const at = Date.parse(atText);
		const kept = await this.store.get(machine);
		const removal = await this.store.getRemoval(machine);
		WorkerRegistrationApplier.checkOwner(machine, kept?.by ?? removal?.by, by);
		if (kept !== undefined && at < Date.parse(kept.registration.registeredAt)) {
			return WorkerRegistrationApplier.done(`unregister of ${machine} (${entry}) ignored: the registration kept is dated ${kept.registration.registeredAt}, later than ${atText}.`);
		}
		if (kept === undefined && removal !== undefined && at <= Date.parse(removal.at)) {
			return WorkerRegistrationApplier.done(`unregister of ${machine} (${entry}) already applied.`);
		}
		// A registration kept next to an older mark is newer than it (a register is applied only after the mark), so the new mark is never older.
		await this.store.remove({ machine, at: atText, entry, by });
		return WorkerRegistrationApplier.done(`unregistered ${machine} at ${atText} (${entry}).`);
	}

	private static done(message: string): WorkerApplyResult {
		return { exitCode: WORKER_APPLY_EXIT.done, message };
	}
}
