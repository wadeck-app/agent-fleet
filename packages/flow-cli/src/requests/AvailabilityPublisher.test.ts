import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AvailabilityPublisher } from './AvailabilityPublisher.js';
import { InMemoryRequestStore } from './InMemoryRequestStore.js';
import type { FlowRequest } from './RequestDocument.js';
import type { RequestRecord } from './RequestStore.js';
import { FakeAvailabilityOutbox } from './testing/FakeAvailabilityOutbox.js';
import { FakeWorkerCatalog } from './testing/FakeWorkerCatalog.js';

const request = (requestId: string): FlowRequest => ({ requestId }) as unknown as FlowRequest;
const record = (state: 'received' | 'running' | 'finished' | 'delivered', requestId: string): RequestRecord =>
	({ state, request: request(requestId), peer: 'coordinator' }) as unknown as RequestRecord;

describe('AvailabilityPublisher', () => {
	let outbox: FakeAvailabilityOutbox;
	let catalog: FakeWorkerCatalog;
	let store: InMemoryRequestStore;
	const log = vi.fn();
	let clock: Date;

	const makePublisher = (capacity = 2): AvailabilityPublisher =>
		new AvailabilityPublisher({ outbox, catalog, store, workerName: 'mac-m2', coordinator: 'thinkcentre', capacity, version: '1.2.3', now: () => clock, log });

	beforeEach(() => {
		outbox = new FakeAvailabilityOutbox();
		catalog = new FakeWorkerCatalog();
		catalog.current = [{ flow: 'sandbox-probe', project: 'flow-probe' }];
		store = new InMemoryRequestStore();
		clock = new Date('2026-12-25T11:00:00.000Z');
		log.mockReset();
	});

	it('sends the registration then the presence to the coordinator on the first call', async () => {
		await makePublisher().publish();

		expect(outbox.sent.map(sent => [sent.coordinator, sent.topic])).toEqual([
			['thinkcentre', 'worker-registration'],
			['thinkcentre', 'worker-presence'],
		]);
		expect(outbox.sent[0]?.document).toMatchObject({ machine: 'mac-m2', version: '1.2.3', capacity: 2, flows: [{ flow: 'sandbox-probe', project: 'flow-probe' }] });
		expect(outbox.sent[1]?.document).toMatchObject({ machine: 'mac-m2', freeSlots: 2, running: [], at: '2026-12-25T11:00:00.000Z' });
	});

	it('sends the presence alone, with a new date, while the registration content is unchanged', async () => {
		const publisher = makePublisher();
		await publisher.publish();
		clock = new Date('2026-12-25T11:00:30.000Z');
		await publisher.publish();

		expect(outbox.sent.map(sent => sent.topic)).toEqual(['worker-registration', 'worker-presence', 'worker-presence']);
		expect(outbox.sent[2]?.document).toMatchObject({ at: '2026-12-25T11:00:30.000Z' });
	});

	it('sends the registration again when a flow appears', async () => {
		const publisher = makePublisher();
		await publisher.publish();
		catalog.current = [...catalog.current, { flow: 'other', project: 'flow-probe' }];
		await publisher.publish();

		expect(outbox.sent.map(sent => sent.topic)).toEqual(['worker-registration', 'worker-presence', 'worker-registration', 'worker-presence']);
		expect(outbox.sent[2]?.document.flows).toHaveLength(2);
	});

	it('counts received and running requests as held, not finished or delivered ones', async () => {
		await store.put(record('received', 'r1'));
		await store.put(record('running', 'r2'));
		await store.put(record('finished', 'r3'));
		await store.put(record('delivered', 'r4'));
		await makePublisher(3).publish();

		expect(outbox.sent[1]?.document).toMatchObject({ freeSlots: 1, running: ['r1', 'r2'] });
	});

	it('retries the registration at the next call when its send failed, and skips the presence of the failed call', async () => {
		const publisher = makePublisher();
		outbox.failNext();
		await expect(publisher.publish()).rejects.toThrow('coordinator unreachable');
		expect(outbox.sent).toEqual([]);

		await publisher.publish();
		expect(outbox.sent.map(sent => sent.topic)).toEqual(['worker-registration', 'worker-presence']);
	});

	it('lets a failing presence reach the caller and still sends the next one', async () => {
		const publisher = makePublisher();
		await publisher.publish();
		outbox.failNext();
		await expect(publisher.publish()).rejects.toThrow('coordinator unreachable');
		await publisher.publish();

		expect(outbox.sent.map(sent => sent.topic)).toEqual(['worker-registration', 'worker-presence', 'worker-presence']);
	});

	it('sends nothing when the catalog cannot be read: a partial list would hide flows', async () => {
		catalog.failure = new Error('flows.yml unreadable');
		await expect(makePublisher().publish()).rejects.toThrow('flows.yml unreadable');
		expect(outbox.sent).toEqual([]);
	});
});
