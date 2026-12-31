import { describe, expect, it, vi } from 'vitest';

import { CarrierCli } from './CarrierCli.js';
import { DistributeRequestInbox } from './DistributeRequestInbox.js';
import type { RequestLog } from '../requests/RequestWorkerLoop.js';
import { FakeProcessRunner } from '../requests/testing/FakeProcessRunner.js';

const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64');

function build() {
	const runner = new FakeProcessRunner();
	const log = vi.fn<RequestLog>();
	return { runner, log, inbox: new DistributeRequestInbox(new CarrierCli(runner), log) };
}

describe('DistributeRequestInbox', () => {
	describe('next()', () => {
		it('lists the flow-request topic as JSON and decodes each payload with its id and sender', async () => {
			const { runner, inbox } = build();
			const raw = '{"requestId":"k1","note":"é"}';
			runner.answer(0, JSON.stringify({ messages: [{ id: 'm1', peer: 'mac-a', topic: 'flow-request', size: 5, payloadBase64: b64(raw), extra: 1 }] }));
			expect(await inbox.next()).toEqual([{ handle: 'm1', peer: 'mac-a', raw }]);
			expect(runner.runs).toEqual([{ program: 'machine', args: ['inbox', '--topic', 'flow-request', '--json'], stdin: undefined }]);
		});

		it('reads the topic it was given (worker documents)', async () => {
			const runner = new FakeProcessRunner();
			const inbox = new DistributeRequestInbox(new CarrierCli(runner), vi.fn<RequestLog>(), 'flow-other');
			runner.answer(0, '{"messages":[]}');
			await inbox.next();
			expect(runner.runs[0].args).toEqual(['inbox', '--topic', 'flow-other', '--json']);
		});

		it('returns an empty list for an empty inbox', async () => {
			const { runner, inbox } = build();
			runner.answer(0, '{"messages":[]}');
			expect(await inbox.next()).toEqual([]);
		});

		it('throws naming command, exit code and stderr on a non-zero exit (no empty list)', async () => {
			const { runner, inbox } = build();
			runner.answer(3, '', 'daemon not running. Fix: machine start');
			await expect(inbox.next()).rejects.toThrow('"machine inbox --topic flow-request --json" exited with code 3: daemon not running. Fix: machine start');
		});

		it('throws on unparsable JSON, naming the command, the exit code and the start of stdout', async () => {
			const { runner, inbox } = build();
			runner.answer(0, 'not json at all');
			await expect(inbox.next()).rejects.toThrow(/"machine inbox --topic flow-request --json".*exit code 0.*not valid JSON.*not json at all.*Fix:/s);
		});

		it.each([
			['no messages array', '{}'],
			['a message that is not an object', '{"messages":[1]}'],
			['a message without id', JSON.stringify({ messages: [{ peer: 'a', payloadBase64: '' }] })],
			['a message without peer', JSON.stringify({ messages: [{ id: 'm1', payloadBase64: '' }] })],
			['a message without payloadBase64', JSON.stringify({ messages: [{ id: 'm1', peer: 'a' }] })],
			['a payload that is not base64', JSON.stringify({ messages: [{ id: 'm1', peer: 'a', payloadBase64: '%%%' }] })],
		])('throws on an unexpected shape: %s', async (_name, stdout) => {
			const { runner, inbox } = build();
			runner.answer(0, stdout);
			await expect(inbox.next()).rejects.toThrow(/"machine inbox --topic flow-request --json".*Fix:/s);
		});
	});

	describe('ack()', () => {
		it('runs machine inbox ack <id>', async () => {
			const { runner, inbox } = build();
			runner.answer(0);
			await inbox.ack('m1');
			expect(runner.runs[0].args).toEqual(['inbox', 'ack', 'm1']);
		});

		it('exit 1 means already acked: success, with a log line', async () => {
			const { runner, inbox, log } = build();
			runner.answer(1, '', 'no such message');
			await inbox.ack('m1');
			expect(log).toHaveBeenCalledWith('info', expect.stringMatching(/m1.*already acked.*no such message/));
		});

		it('any other failure throws with the cause and the Fix from stderr', async () => {
			const { runner, inbox } = build();
			runner.answer(3, '', 'inbox locked. Fix: retry');
			await expect(inbox.ack('m1')).rejects.toThrow('"machine inbox ack m1" exited with code 3: inbox locked. Fix: retry');
		});

		it('refuses an id that machine would read as an option', async () => {
			const { runner, inbox } = build();
			await expect(inbox.ack('--all')).rejects.toThrow(/--all.*Fix:/s);
			expect(runner.runs).toHaveLength(0);
		});
	});
});
