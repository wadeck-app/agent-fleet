import type { AvailabilityOutbox } from './AvailabilityOutbox.js';
import type { MachineCli } from './MachineCli.js';
import type { RequestLog } from './RequestWorkerLoop.js';

/** `machine send` exit code: handed over but not acknowledged by the peer yet. */
const EXIT_NOT_ACKNOWLEDGED = 1;

/**
 * Worker documents carried by `machine send <coordinator> <topic>`. No key: a presence is meant to replace the previous one, and a
 * registration is only sent when its content changed. Exit 1 (not acknowledged yet) counts as sent, the message waits in the machine outbox.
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
		const args = ['send', coordinator, topic, '--stdin', '--json'];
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
