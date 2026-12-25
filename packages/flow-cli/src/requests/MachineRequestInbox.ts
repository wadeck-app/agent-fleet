import type { InboxDocument, RequestInbox } from './RequestInbox.js';
import type { MachineCli } from './MachineCli.js';
import type { RequestLog } from './RequestWorkerLoop.js';

const REQUEST_TOPIC = 'flow-request';
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Documents of one topic carried by `machine` (flow requests by default; the coordinator also reads the worker topics):
 * one inbox message per document, its id is the ack handle, its peer the sender.
 */
export class MachineRequestInbox implements RequestInbox {
	constructor(
		private readonly machine: MachineCli,
		private readonly log: RequestLog,
		private readonly topic: string = REQUEST_TOPIC,
	) {}

	async next(): Promise<InboxDocument[]> {
		const args = ['inbox', '--topic', this.topic, '--json'];
		const result = await this.machine.run(args);
		if (result.exitCode !== 0) {
			throw this.machine.failure(args, result);
		}
		const bad = (problem: string): Error =>
			new Error(
				`"${this.machine.commandText(args)}" (exit code ${result.exitCode}) ${problem}; stdout starts with: ${JSON.stringify(result.stdout.slice(0, 200))}. Fix: check that the installed machine CLI supports "inbox --topic --json" (machine --version).`,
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
			const { id, peer, payloadBase64 } = (message ?? {}) as Record<string, unknown>;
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
		const args = ['inbox', 'ack', handle];
		const result = await this.machine.run(args);
		if (result.exitCode === 0) {
			return;
		}
		if (result.exitCode === 1) {
			this.log('info', `Message ${handle} is already acked (${this.machine.commandText(args)} exited 1: ${result.stderr.trim() || 'no stderr'}); nothing to do.`);
			return;
		}
		throw this.machine.failure(args, result);
	}
}
