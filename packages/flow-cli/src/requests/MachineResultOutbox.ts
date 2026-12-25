import type { MachineCli } from './MachineCli.js';
import type { OutgoingResult, ResultOutbox } from './ResultOutbox.js';
import type { RequestLog } from './RequestWorkerLoop.js';

const TOPIC = 'flow-result';
/** `machine send` exit code: handed over but not acknowledged by the peer yet. */
const EXIT_NOT_ACKNOWLEDGED = 1;

/**
 * Results carried by `machine send <peer> flow-result`, keyed by the requestId: machine deduplicates a resend after a crash.
 * Exit 1 (not acknowledged yet) counts as sent, because the message waits in the machine outbox and a second send would duplicate it.
 */
export class MachineResultOutbox implements ResultOutbox {
	constructor(
		private readonly machine: MachineCli,
		private readonly log: RequestLog,
	) {}

	async send({ peer, result }: OutgoingResult): Promise<void> {
		const checks: Array<[string, string]> = [['peer', peer], ['requestId', result.requestId]];
		for (const [name, value] of checks) {
			if (value.startsWith('-')) {
				throw new Error(`The ${name} ${JSON.stringify(value)} would be read as an option by machine send. Fix: use a machine name / requestId that does not start with "-".`);
			}
		}
		const args = ['send', peer, TOPIC, '--stdin', '--key', result.requestId, '--json'];
		const outcome = await this.machine.run(args, JSON.stringify(result));
		if (outcome.exitCode === 0) {
			return;
		}
		if (outcome.exitCode === EXIT_NOT_ACKNOWLEDGED) {
			this.log(
				'info',
				`Result of ${result.requestId} for ${peer} is not acknowledged yet: it waits in the machine outbox and is never sent again from here. ` +
					`machine said: ${outcome.stderr.trim() || '(no stderr)'}; stdout: ${outcome.stdout.trim() || '(empty)'}`,
			);
			return;
		}
		throw this.machine.failure(args, outcome);
	}
}
