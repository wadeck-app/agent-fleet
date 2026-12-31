import { CARRIER_ARGS, type CarrierCli } from './CarrierCli.js';
import type { OutgoingResult, ResultOutbox } from '../requests/ResultOutbox.js';
import type { RequestLog } from '../requests/RequestWorkerLoop.js';

const TOPIC = 'flow-result';
/** `machine send` exit code: handed over but not acknowledged by the peer yet. */
const EXIT_NOT_ACKNOWLEDGED = 1;

/**
 * Results carried by `machine send <peer> flow-result`, keyed by the requestId: machine deduplicates a resend after a crash.
 * Exit 1 (not acknowledged yet) counts as sent, because the message waits in the machine outbox and a second send would duplicate it.
 */
export class DistributeResultOutbox implements ResultOutbox {
	constructor(
		private readonly carrier: CarrierCli,
		private readonly log: RequestLog,
	) {}

	async send({ peer, result }: OutgoingResult): Promise<void> {
		const checks: Array<[string, string]> = [['peer', peer], ['requestId', result.requestId]];
		for (const [name, value] of checks) {
			if (value.startsWith('-')) {
				throw new Error(`The ${name} ${JSON.stringify(value)} would be read as an option by machine send. Fix: use a machine name / requestId that does not start with "-".`);
			}
		}
		const args = CARRIER_ARGS.send(peer, TOPIC, result.requestId);
		const outcome = await this.carrier.run(args, JSON.stringify(result));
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
		throw this.carrier.failure(args, outcome);
	}
}
