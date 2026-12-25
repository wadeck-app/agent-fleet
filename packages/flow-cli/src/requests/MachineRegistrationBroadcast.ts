import { createHash } from 'node:crypto';

import type { AnnouncementStateStore } from './AnnouncementStateStore.js';
import type { MachineCli } from './MachineCli.js';
import type { PeerOnlineState } from './PeerOnlineState.js';
import type { BroadcastOutcome, RegistrationBroadcast } from './RegistrationBroadcast.js';
import type { RequestLog } from './RequestWorkerLoop.js';
import { REGISTRATION_TOPIC, WorkerDocuments, type WorkerRegistration } from './WorkerDocuments.js';

/** `machine send` exit code: handed over but not acknowledged by the peer yet; the message waits in the machine outbox. */
const EXIT_NOT_ACKNOWLEDGED = 1;

/**
 * Registration to every peer of `machine list --json`, one `machine send <peer> worker-registration` each (no `--wake`).
 * Keeps, in the state store, which peers have the current content: a call sends to the others only, all of them when the
 * content changed. The date of the document is kept while the content is, so the machine key of a retry is the same.
 * Peers on another network are skipped (named once in the log). A failing peer is logged and retried by the next call; it
 * never stops the others. Replaceable by a send-to-all of `machine`.
 */
export class MachineRegistrationBroadcast implements RegistrationBroadcast {
	private loggedOffNetwork = '';

	constructor(
		private readonly machine: MachineCli,
		private readonly peers: PeerOnlineState,
		private readonly state: AnnouncementStateStore,
		private readonly log: RequestLog,
	) {}

	/** @throws Error when the peers cannot be listed or the state cannot be read or written. */
	async send(registration: WorkerRegistration): Promise<BroadcastOutcome> {
		const contentHash = createHash('sha256').update(WorkerDocuments.registrationContent(registration)).digest('hex');
		const previous = await this.state.load();
		const sameContent = previous?.contentHash === contentHash;
		const document: WorkerRegistration = { ...registration, registeredAt: sameContent ? previous.registeredAt : registration.registeredAt };

		const peers = await this.peers.peers();
		const names = peers.map(peer => peer.name);
		const announced = new Set(sameContent ? previous.announcedTo.filter(name => names.includes(name)) : []);

		const skipped = peers.filter(peer => !announced.has(peer.name) && peer.offNetwork).map(peer => peer.name);
		this.logOffNetwork(skipped);

		for (const peer of peers.filter(candidate => !announced.has(candidate.name) && !candidate.offNetwork)) {
			if (await this.sendTo(peer.name, document)) {
				announced.add(peer.name);
			}
		}

		const announcedTo = [...announced].sort();
		if (!sameContent || announcedTo.join('\n') !== previous.announcedTo.join('\n')) {
			await this.state.save({ contentHash, registeredAt: document.registeredAt, announcedTo });
		}
		return { complete: names.every(name => announced.has(name)) };
	}

	private logOffNetwork(skipped: string[]): void {
		const key = skipped.join('\n');
		if (key !== this.loggedOffNetwork && skipped.length > 0) {
			this.log('info', `The registration is not sent to ${skipped.join(', ')}: not on this network (it is sent when they are).`);
		}
		this.loggedOffNetwork = key;
	}

	/** @returns true when the document was handed to machine for this peer. */
	private async sendTo(peer: string, document: WorkerRegistration): Promise<boolean> {
		try {
			if (peer.startsWith('-')) {
				throw new Error(`the machine name ${JSON.stringify(peer)} would be read as an option by machine send. Fix: rename the machine`);
			}
			const args = ['send', peer, REGISTRATION_TOPIC, '--stdin', '--key', `${REGISTRATION_TOPIC}-${document.machine}-${document.registeredAt}`, '--json'];
			const outcome = await this.machine.run(args, JSON.stringify(document));
			if (outcome.exitCode === 0) {
				return true;
			}
			if (outcome.exitCode === EXIT_NOT_ACKNOWLEDGED) {
				this.log(
					'info',
					`The registration for ${peer} is not acknowledged yet: it waits in the machine outbox. ` +
						`machine said: ${outcome.stderr.trim() || '(no stderr)'}; stdout: ${outcome.stdout.trim() || '(empty)'}`,
				);
				return true;
			}
			throw this.machine.failure(args, outcome);
		} catch (error) {
			this.log('error', `Cannot send the registration to ${peer}: ${error instanceof Error ? error.message : String(error)}. The next cycle retries it; the other peers are not affected.`);
			return false;
		}
	}
}
