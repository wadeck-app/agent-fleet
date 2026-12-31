import type { InboxDocument, RequestInbox } from '../requests/RequestInbox.js';
import { CARRIER_ARGS, type CarrierCli } from './CarrierCli.js';
import type { RequestLog } from '../requests/RequestWorkerLoop.js';

const REQUEST_TOPIC = 'flow-request';
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Documents of one topic carried by `machine` (flow requests by default):
 * one inbox message per document, its id is the ack handle, its peer the sender.
 */
export class DistributeRequestInbox implements RequestInbox {
	constructor(
		private readonly carrier: CarrierCli,
		private readonly log: RequestLog,
		private readonly topic: string = REQUEST_TOPIC,
	) {}

	async next(): Promise<InboxDocument[]> {
		const args = CARRIER_ARGS.inbox(this.topic);
		const result = await this.carrier.run(args);
		if (result.exitCode !== 0) {
			throw this.carrier.failure(args, result);
		}
		const bad = (problem: string): Error =>
			new Error(
				`"${this.carrier.commandText(args)}" (exit code ${result.exitCode}) ${problem}; stdout starts with: ${JSON.stringify(result.stdout.slice(0, 200))}. Fix: check that the installed machine CLI supports "inbox --topic --json" (machine --version).`,
			);
		let parsed: unknown;
		try {
			parsed = JSON.parse(result.stdout);
		} catch (error) {
			throw bad(`printed text that is not valid JSON (${String(error)})`);
		}
		const messages = (parsed as { messages?: unknown } | null)?.messages;
		if (!Array.isArray(messages)) {
			throw bad('printed JSON without a "messages" array');
		}
		return messages.map((message: unknown, index) => {
			const field = (name: string): unknown => (typeof message === 'object' && message !== null ? Reflect.get(message, name) : undefined);
			const id = field('id');
			const peer = field('peer');
			const payloadBase64 = field('payloadBase64');
			if (typeof id !== 'string' || id === '' || typeof peer !== 'string' || peer === '' || typeof payloadBase64 !== 'string') {
				throw bad(`printed message #${index} without a string "id", "peer" and "payloadBase64"`);
			}
			if (!BASE64.test(payloadBase64)) {
				throw bad(`printed message ${id} whose "payloadBase64" is not base64`);
			}
			return { handle: id, peer, raw: Buffer.from(payloadBase64, 'base64').toString('utf8') };
		});
	}

	async ack(handle: string): Promise<void> {
		if (handle.startsWith('-')) {
			throw new Error(`Message id ${JSON.stringify(handle)} would be read as an option by machine. Fix: the id must come from "machine inbox --json".`);
		}
		const args = CARRIER_ARGS.ack(handle);
		const result = await this.carrier.run(args);
		if (result.exitCode === 0) {
			return;
		}
		if (result.exitCode === 1) {
			this.log('info', `Message ${handle} is already acked (${this.carrier.commandText(args)} exited 1: ${result.stderr.trim() || 'no stderr'}); nothing to do.`);
			return;
		}
		throw this.carrier.failure(args, result);
	}
}
