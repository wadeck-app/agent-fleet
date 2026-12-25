import { describe, expect, it, vi } from 'vitest';

import { InMemoryRequestStore } from './InMemoryRequestStore.js';
import type { FlowRequest } from './RequestDocument.js';
import { RequestWorkerLoop, type RequestLog } from './RequestWorkerLoop.js';
import type { RunEnd } from './RunGateway.js';
import { RunStartError } from './RunStartError.js';
import { FakeRequestInbox } from './testing/FakeRequestInbox.js';
import { FakeResultOutbox } from './testing/FakeResultOutbox.js';
import { FakeRunGateway } from './testing/FakeRunGateway.js';

const REF = { kind: 'task', id: 'k1', key: 'TASK-39' };

function document(overrides: Record<string, unknown> = {}): string {
	return JSON.stringify({
		v: 1,
		kind: 'flow-request',
		requestId: 'k1',
		flow: 'sandbox-claude-3plus2',
		project: 'todo',
		params: { title: 'Fix the login test' },
		requester: 'task-owner',
		ref: REF,
		createdAt: '2026-12-25T11:00:00Z',
		...overrides,
	});
}

function storedRequest(overrides: Partial<FlowRequest> = {}): FlowRequest {
	return { v: 1, kind: 'flow-request', requestId: 'k1', flow: 'f', project: 'p', params: {}, requester: 'me', createdAt: '2026-12-25T11:00:00Z', ...overrides };
}

function build() {
	const journal: string[] = [];
	const inbox = new FakeRequestInbox(journal);
	const outbox = new FakeResultOutbox(journal);
	const gateway = new FakeRunGateway(journal);
	const store = new InMemoryRequestStore(journal);
	let tick = 0;
	const now = (): Date => new Date(Date.parse('2026-12-25T11:03:00Z') + tick++ * 1000);
	const log = vi.fn<RequestLog>();
	// A new loop on the same ports is a restarted worker.
	const makeLoop = (): RequestWorkerLoop => new RequestWorkerLoop({ inbox, outbox, gateway, store, workerName: 'mac-m2', now, log });
	const errors = (): string[] => log.mock.calls.filter(([level]) => level === 'error').map(([, message]) => message);
	return { journal, inbox, outbox, gateway, store, log, errors, makeLoop, loop: makeLoop() };
}

const COMPLETED: RunEnd = { status: 'completed', outputs: { report: 'done' } };

describe('RequestWorkerLoop', () => {
	describe('happy path', () => {
		it('starts the run with the request fields and the requestId as key, then sends a completed result', async () => {
			const { inbox, outbox, gateway, store, loop } = build();
			inbox.push('h1', document());
			await loop.process();

			expect(gateway.startCalls).toEqual([
				{ flow: 'sandbox-claude-3plus2', project: 'todo', params: { title: 'Fix the login test' }, requester: 'task-owner', requestId: 'k1', ref: REF },
			]);
			gateway.end('exec-1', COMPLETED);
			await loop.idle();

			expect(outbox.sent).toEqual([
				{
					v: 1,
					kind: 'flow-result',
					requestId: 'k1',
					status: 'completed',
					comment: 'Run exec-1 completed.',
					executionId: 'exec-1',
					outputs: { report: 'done' },
					ref: REF,
					by: 'mac-m2',
					finishedAt: expect.stringMatching(/^2026-12-25T11:03:\d\d\.000Z$/),
				},
			]);
			expect((await store.get('k1'))?.state).toBe('delivered');
			expect(inbox.acked).toEqual(['h1']);
		});

		it('saves before acking, acks before starting, stores the result before sending, marks delivered after the send', async () => {
			const { journal, inbox, gateway, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			gateway.end('exec-1', COMPLETED);
			await loop.idle();
			expect(journal).toEqual(['save:received', 'ack:h1', 'start:k1', 'save:running', 'save:finished', 'send:k1:completed', 'save:delivered']);
		});

		it('does not ack when the save fails, and handles the document on the next process()', async () => {
			const { inbox, gateway, store, errors, loop } = build();
			inbox.push('h1', document());
			store.failNextPut();
			await loop.process();
			expect(inbox.acked).toEqual([]);
			expect(gateway.startCalls).toHaveLength(0);
			expect(errors()[0]).toMatch(/h1 not handled.*Fix:/);

			await loop.process();
			expect(inbox.acked).toEqual(['h1']);
			expect(gateway.startCalls).toHaveLength(1);
		});
	});

	describe('run end kinds', () => {
		it('failed: the lastError is the comment', async () => {
			const { inbox, outbox, gateway, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			gateway.end('exec-1', { status: 'failed', lastError: 'Step build exited with code 2' });
			await loop.idle();
			expect(outbox.sent[0]).toMatchObject({ status: 'failed', comment: 'Step build exited with code 2', executionId: 'exec-1' });
		});

		it('failed without lastError: says so and points to flow history', async () => {
			const { inbox, outbox, gateway, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			gateway.end('exec-1', { status: 'failed' });
			await loop.idle();
			expect(outbox.sent[0].comment).toMatch(/no error message.*flow history on mac-m2/);
		});

		it('cancelled', async () => {
			const { inbox, outbox, gateway, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			gateway.end('exec-1', { status: 'cancelled' });
			await loop.idle();
			expect(outbox.sent[0]).toMatchObject({ status: 'cancelled', comment: 'Run exec-1 was cancelled.' });
		});

		it('truncates a 5000 character lastError to the 2000 character comment limit', async () => {
			const { inbox, outbox, gateway, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			gateway.end('exec-1', { status: 'failed', lastError: 'e'.repeat(5000) });
			await loop.idle();
			expect(outbox.sent[0].comment).toHaveLength(2000);
		});

		it('truncates outputs over 8 KiB and says so in the comment', async () => {
			const { inbox, outbox, gateway, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			gateway.end('exec-1', { status: 'completed', outputs: { report: 'r'.repeat(20000) } });
			await loop.idle();
			expect(outbox.sent[0].outputs?.report).toHaveLength(8192);
			expect(outbox.sent[0].comment).toMatch(/outputs truncated/);
		});
	});

	describe('refused documents', () => {
		it('unknown v: sends refused with cause and fix, then acks (send first), starts nothing', async () => {
			const { journal, inbox, outbox, gateway, loop } = build();
			inbox.push('h1', document({ v: 2 }));
			await loop.process();
			expect(journal).toEqual(['send:k1:refused', 'ack:h1']);
			expect(gateway.startCalls).toHaveLength(0);
			expect(outbox.sent[0].comment).toMatch(/version 2.*Fix:/);
			expect(outbox.sent[0]).not.toHaveProperty('executionId');
			expect(outbox.sent[0]).not.toHaveProperty('ref');
		});

		it('invalid field with readable id: refused naming the field', async () => {
			const { inbox, outbox, loop } = build();
			inbox.push('h1', document({ params: { n: 1 } }));
			await loop.process();
			expect(outbox.sent[0]).toMatchObject({ requestId: 'k1', status: 'refused' });
			expect(outbox.sent[0].comment).toMatch(/params\.n/);
		});

		it('bad JSON with a readable requestId: refused', async () => {
			const { inbox, outbox, loop } = build();
			inbox.push('h1', '{"requestId":"abc-1", broken');
			await loop.process();
			expect(outbox.sent[0]).toMatchObject({ requestId: 'abc-1', status: 'refused' });
			expect(inbox.acked).toEqual(['h1']);
		});

		it('bad JSON without requestId: no result, logged with cause and fix, acked so it does not loop', async () => {
			const { inbox, outbox, errors, loop } = build();
			inbox.push('h1', 'garbage');
			await loop.process();
			expect(outbox.sent).toHaveLength(0);
			expect(inbox.acked).toEqual(['h1']);
			expect(errors()[0]).toMatch(/h1 dropped.*no readable requestId.*not valid JSON.*Fix:/);
		});

		it('a failed send of a refusal leaves the document unacked, and the next process() answers it', async () => {
			const { inbox, outbox, loop } = build();
			inbox.push('h1', document({ v: 2 }));
			outbox.failNext();
			await loop.process();
			expect(inbox.acked).toEqual([]);
			await loop.process();
			expect(inbox.acked).toEqual(['h1']);
			expect(outbox.sent).toHaveLength(1);
		});
	});

	describe('run start failures', () => {
		it.each([
			['unknown-flow', 'Flow "nope" does not exist in project todo.', 'Check the flow id with flow list.'],
			['unknown-project', 'Project "zzz" is not registered.', 'Register it with flow project add.'],
			['missing-input', 'Input "title" is required.', 'Add "title" to params.'],
		] as const)('%s becomes a refused result carrying cause and fix', async (kind, reason, fix) => {
			const { inbox, outbox, gateway, store, loop } = build();
			gateway.startError = new RunStartError(kind, reason, fix);
			inbox.push('h1', document());
			await loop.process();
			expect(outbox.sent).toHaveLength(1);
			expect(outbox.sent[0]).toMatchObject({ status: 'refused', comment: `${reason} Fix: ${fix}`, ref: REF });
			expect(outbox.sent[0]).not.toHaveProperty('executionId');
			expect((await store.get('k1'))?.state).toBe('delivered');
		});

		it('a refused request answered again is not retried as a new run', async () => {
			const { inbox, outbox, gateway, loop } = build();
			gateway.startError = new RunStartError('unknown-flow', 'Flow unknown.', 'Fix it.');
			inbox.push('h1', document());
			await loop.process();
			inbox.push('h2', document());
			await loop.process();
			expect(gateway.startCalls).toHaveLength(1);
			expect(outbox.sent).toHaveLength(2);
			expect(outbox.sent[1]).toEqual(outbox.sent[0]);
		});

		it('an unexpected start error sends nothing, keeps the request received, and retries on the next process()', async () => {
			const { inbox, outbox, gateway, store, errors, loop } = build();
			gateway.startError = new Error('daemon unreachable');
			inbox.push('h1', document());
			await loop.process();
			expect(outbox.sent).toHaveLength(0);
			expect((await store.get('k1'))?.state).toBe('received');
			expect(errors()[0]).toMatch(/daemon unreachable.*Fix:/);

			gateway.startError = undefined;
			await loop.process();
			expect(gateway.runs.size).toBe(1);
			expect((await store.get('k1'))?.state).toBe('running');
		});
	});

	describe('idempotency', () => {
		it('a duplicate while running starts no second run and sends one result', async () => {
			const { inbox, outbox, gateway, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			inbox.push('h2', document());
			await loop.process();
			expect(inbox.acked).toEqual(['h1', 'h2']);
			expect(gateway.startCalls).toHaveLength(1);

			gateway.end('exec-1', COMPLETED);
			await loop.idle();
			expect(outbox.sent).toHaveLength(1);
		});

		it('a duplicate after the run finished resends the same stored result, never a second run', async () => {
			const { inbox, outbox, gateway, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			gateway.end('exec-1', COMPLETED);
			await loop.idle();

			inbox.push('h2', document());
			await loop.process();
			expect(gateway.startCalls).toHaveLength(1);
			expect(outbox.sent).toHaveLength(2);
			// Same document, same finishedAt even though the clock moved on.
			expect(outbox.sent[1]).toEqual(outbox.sent[0]);
		});

		it('a duplicate with different content keeps the first request and logs cause and fix', async () => {
			const { inbox, gateway, errors, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			inbox.push('h2', document({ flow: 'other' }));
			await loop.process();
			expect(gateway.startCalls).toHaveLength(1);
			expect(gateway.startCalls[0].flow).toBe('sandbox-claude-3plus2');
			expect(errors()[0]).toMatch(/different content.*Fix:/);
		});
	});

	describe('send failure', () => {
		it('keeps the result stored, and resends it on the next process()', async () => {
			const { inbox, outbox, gateway, store, errors, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			outbox.failNext();
			gateway.end('exec-1', COMPLETED);
			await loop.idle();

			expect(outbox.sent).toHaveLength(0);
			expect((await store.get('k1'))?.state).toBe('finished');
			expect(errors()[0]).toMatch(/outbox unreachable.*Fix:/);

			await loop.process();
			expect(outbox.sent).toHaveLength(1);
			expect((await store.get('k1'))?.state).toBe('delivered');
			await loop.process();
			expect(outbox.sent).toHaveLength(1);
		});
	});

	describe('recovery after a restart', () => {
		it('resumes a running request through statusOf/awaitEnd without starting it again', async () => {
			const { inbox, outbox, gateway, makeLoop, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			// Worker restarts: the first loop is gone, the run goes on in the daemon.
			gateway.disconnectWaiters();

			const restarted = makeLoop();
			await restarted.recover();
			gateway.end('exec-1', COMPLETED);
			await restarted.idle();

			expect(gateway.startCalls).toHaveLength(1);
			expect(outbox.sent).toHaveLength(1);
			expect(outbox.sent[0]).toMatchObject({ status: 'completed', executionId: 'exec-1' });
		});

		it('delivers directly a run that ended while the worker was down', async () => {
			const { inbox, outbox, gateway, makeLoop, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			gateway.disconnectWaiters();
			gateway.end('exec-1', { status: 'failed', lastError: 'boom' });

			await makeLoop().recover();
			expect(outbox.sent).toHaveLength(1);
			expect(outbox.sent[0]).toMatchObject({ status: 'failed', comment: 'boom' });
		});

		it('resends a finished-not-delivered result', async () => {
			const { inbox, outbox, gateway, makeLoop, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			outbox.failNext();
			gateway.end('exec-1', COMPLETED);
			await loop.idle();

			await makeLoop().recover();
			expect(outbox.sent).toHaveLength(1);
			expect(gateway.startCalls).toHaveLength(1);
		});

		it('does nothing for a delivered request', async () => {
			const { inbox, outbox, gateway, makeLoop, loop } = build();
			inbox.push('h1', document());
			await loop.process();
			gateway.end('exec-1', COMPLETED);
			await loop.idle();
			await makeLoop().recover();
			expect(outbox.sent).toHaveLength(1);
		});

		it('a crash between ack and start: the received record starts exactly one run', async () => {
			const { gateway, store, outbox, makeLoop } = build();
			await store.put({ state: 'received', request: storedRequest(), peer: 'stored-peer' });
			const restarted = makeLoop();
			await restarted.recover();
			await restarted.recover();
			expect(gateway.runs.size).toBe(1);
			gateway.end('exec-1', COMPLETED);
			await restarted.idle();
			expect(outbox.sent).toHaveLength(1);
		});

		it('a run unknown to the daemon is reported failed, not restarted', async () => {
			const { gateway, store, outbox, errors, makeLoop } = build();
			await store.put({ state: 'running', request: storedRequest(), peer: 'stored-peer', executionId: 'exec-9' });
			await makeLoop().recover();
			expect(gateway.startCalls).toHaveLength(0);
			expect(outbox.sent[0]).toMatchObject({ status: 'failed', executionId: 'exec-9' });
			expect(outbox.sent[0].comment).toMatch(/not restarted.*new requestId/);
			expect(errors()[0]).toMatch(/unknown to the daemon.*Fix:/);
		});

		it('process() also resumes pending records of the store before reading the inbox', async () => {
			const { store, outbox, makeLoop } = build();
			await store.put({
				state: 'finished',
				request: storedRequest(),
				peer: 'stored-peer',
				result: { v: 1, kind: 'flow-result', requestId: 'k1', status: 'completed', comment: 'ok', executionId: 'e1', by: 'mac-m2', finishedAt: '2026-12-25T11:03:00Z' },
			});
			await makeLoop().process();
			expect(outbox.sent).toHaveLength(1);
		});
	});

	describe('peer', () => {
		it('sends every result to the machine that sent the request, and stores it in the record', async () => {
			const { inbox, outbox, gateway, store, loop } = build();
			inbox.push('h1', document(), 'mac-a');
			inbox.push('h2', document({ requestId: 'k2' }), 'mac-b');
			await loop.process();
			expect((await store.get('k1'))?.peer).toBe('mac-a');
			expect((await store.get('k2'))?.peer).toBe('mac-b');
			gateway.end('exec-2', COMPLETED);
			gateway.end('exec-1', COMPLETED);
			await loop.idle();
			expect(outbox.sent.map((result, index) => [result.requestId, outbox.peers[index]]).sort()).toEqual([
				['k1', 'mac-a'],
				['k2', 'mac-b'],
			]);
		});

		it('a refusal for an invalid document goes to the peer of that document', async () => {
			const { inbox, outbox, loop } = build();
			inbox.push('h1', document({ v: 2 }), 'mac-a');
			await loop.process();
			expect(outbox.peers).toEqual(['mac-a']);
		});

		it('a refusal at run start goes to the peer', async () => {
			const { inbox, outbox, gateway, loop } = build();
			gateway.startError = new RunStartError('unknown-flow', 'Flow unknown.', 'Fix it.');
			inbox.push('h1', document(), 'mac-a');
			await loop.process();
			expect(outbox.peers).toEqual(['mac-a']);
		});

		it('a duplicate keeps the first peer: the resent result goes to it, not to the sender of the duplicate', async () => {
			const { inbox, outbox, gateway, store, loop } = build();
			inbox.push('h1', document(), 'mac-a');
			await loop.process();
			gateway.end('exec-1', COMPLETED);
			await loop.idle();

			inbox.push('h2', document(), 'mac-b');
			await loop.process();
			expect((await store.get('k1'))?.peer).toBe('mac-a');
			expect(outbox.peers).toEqual(['mac-a', 'mac-a']);
		});

		it('recovery sends to the stored peer', async () => {
			const { inbox, outbox, gateway, makeLoop, loop } = build();
			inbox.push('h1', document(), 'mac-a');
			await loop.process();
			outbox.failNext();
			gateway.end('exec-1', COMPLETED);
			await loop.idle();
			await makeLoop().recover();
			expect(outbox.peers).toEqual(['mac-a']);
		});
	});
});
