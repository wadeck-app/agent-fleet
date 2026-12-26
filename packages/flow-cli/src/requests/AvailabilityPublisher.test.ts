import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AvailabilityPublisher } from './AvailabilityPublisher.js';
import { FakeRegistrationBroadcast } from './testing/FakeRegistrationBroadcast.js';
import { FakeWorkerCatalog } from './testing/FakeWorkerCatalog.js';

describe('AvailabilityPublisher', () => {
	let broadcast: FakeRegistrationBroadcast;
	let catalog: FakeWorkerCatalog;
	const log = vi.fn();
	let clock: Date;

	const makePublisher = (): AvailabilityPublisher => new AvailabilityPublisher({ broadcast, catalog, workerName: 'mac-m2', version: '1.2.3', now: () => clock, log });

	beforeEach(() => {
		broadcast = new FakeRegistrationBroadcast();
		catalog = new FakeWorkerCatalog();
		catalog.current = [{ flow: 'sandbox-probe', project: 'flow-probe' }];
		clock = new Date('2026-12-25T11:00:00.000Z');
		log.mockReset();
	});

	it('hands the registration (flows, version, no capacity) to the broadcast on the first call', async () => {
		await makePublisher().publish();

		expect(broadcast.sent).toEqual([
			{
				v: 1,
				kind: 'worker-registration',
				machine: 'mac-m2',
				version: '1.2.3',
				flows: [{ flow: 'sandbox-probe', project: 'flow-probe' }],
				registeredAt: '2026-12-25T11:00:00.000Z',
			},
		]);
	});

	it('hands the registration to the broadcast at every call: the broadcast decides whether the content changed', async () => {
		const publisher = makePublisher();
		await publisher.publish();
		clock = new Date('2026-12-25T11:00:30.000Z');
		await publisher.publish();

		expect(broadcast.sent).toHaveLength(2);
	});

	it('logs the registration once while the content is unchanged', async () => {
		const publisher = makePublisher();
		await publisher.publish();
		await publisher.publish();

		expect(log.mock.calls.filter(([level]) => level === 'info')).toHaveLength(1);
	});

	it('sends again when a flow appears', async () => {
		const publisher = makePublisher();
		await publisher.publish();
		catalog.current = [...catalog.current, { flow: 'other', project: 'flow-probe' }];
		await publisher.publish();

		expect(broadcast.sent).toHaveLength(2);
		expect(broadcast.sent[1]?.flows).toHaveLength(2);
	});

	it('retries at the next call when the broadcast failed', async () => {
		const publisher = makePublisher();
		broadcast.failNext();
		await expect(publisher.publish()).rejects.toThrow('machine distribute unreachable');
		expect(broadcast.sent).toEqual([]);

		await publisher.publish();
		expect(broadcast.sent).toHaveLength(1);
	});

	it('sends nothing when the catalog cannot be read: a partial list would hide flows', async () => {
		catalog.failure = new Error('flows.yml unreadable');
		await expect(makePublisher().publish()).rejects.toThrow('flows.yml unreadable');
		expect(broadcast.sent).toEqual([]);
	});

	it('withdraws this machine and logs it', async () => {
		await makePublisher().withdraw();

		expect(broadcast.withdrawn).toEqual(['mac-m2']);
		expect(log).toHaveBeenCalledWith('info', expect.stringContaining('Unregistered mac-m2'));
	});

	it('logs a failing withdrawal with its cause and never throws', async () => {
		broadcast.withdrawFailure = new Error('machine is not running');
		await expect(makePublisher().withdraw()).resolves.toBeUndefined();

		expect(log).toHaveBeenCalledWith('error', expect.stringMatching(/Cannot unregister mac-m2 at stop: machine is not running/));
	});
});
