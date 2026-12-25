import type { AvailabilityOutbox } from './AvailabilityOutbox.js';
import type { MachineCli } from './MachineCli.js';
import type { RequestLog } from './RequestWorkerLoop.js';

/** `machine send` exit code: handed over but not acknowledged by the peer yet. */
const EXIT_NOT_ACKNOWLEDGED = 1;

/**
 * Worker documents carried by `machine send <coordinator> <topic>`, one new key per document (no `--wake`: waking is opt-in). Exit 1 (not acknowledged yet) counts as sent, the message waits in the machine outbox.
 */
export class MachineAvailabilityOutbox implements AvailabilityOutbox {
	constructor(
		private readonly machine: MachineCli,
		private readonly log: RequestLog,
	) {}

	async send(coordinator: string, topic: string, document: object): Promise<void> {
		if (coordinator.startsWith('-')) {
			throw new Error(`The coordinator ${JSON.stringify(coordinator)} would be read as an option by machine send. Fix: set requests.coordinator to a machine name that does not start with "-".`);
		}
		// A new key per document: machine would otherwise treat a second send with the same key as a repeat of the first.
		const { machine, at, registeredAt } = document as { machine?: string; at?: string; registeredAt?: string };
		const stamp = at ?? registeredAt;
		if (machine === undefined || stamp === undefined) {
			throw new Error(`The ${topic} document has no "machine" and no "at"/"registeredAt": cannot derive its machine key. Fix: build it with WorkerDocuments.`);
		}
		const args = ['send', coordinator, topic, '--stdin', '--key', `${topic}-${machine}-${stamp}`, '--json'];
		const outcome = await this.machine.run(args, JSON.stringify(document));
		if (outcome.exitCode === 0) {
			return;
		}
		if (outcome.exitCode === EXIT_NOT_ACKNOWLEDGED) {
			this.log(
				'info',
				`The ${topic} for ${coordinator} is not acknowledged yet: it waits in the machine outbox. ` +
					`machine said: ${outcome.stderr.trim() || '(no stderr)'}; stdout: ${outcome.stdout.trim() || '(empty)'}`,
			);
			return;
		}
		throw this.machine.failure(args, outcome);
	}
}
