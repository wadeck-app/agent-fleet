import { describe, expect, it } from 'vitest';

import { InMemoryWorkerDirectoryStore } from './InMemoryWorkerDirectoryStore.js';
import { WORKER_APPLY_EXIT, WorkerRegistrationApplier, type WorkerApplyRequest } from './WorkerRegistrationApplier.js';

const body = (flows: Array<[string, string]> = [['build', 'app']], version = '1.0'): string =>
	JSON.stringify({ version, flows: flows.map(([flow, project]) => ({ flow, project })) });

const register = (overrides: Partial<WorkerApplyRequest> = {}): WorkerApplyRequest => ({
	operation: 'register',
	machine: 'mac',
	at: '2026-12-25T10:00:00Z',
	schema: '1',
	entry: 'p1',
	body: body(),
	...overrides,
});

const unregister = (overrides: Partial<WorkerApplyRequest> = {}): WorkerApplyRequest => register({ operation: 'unregister', body: undefined, ...overrides });

function make(): { store: InMemoryWorkerDirectoryStore; applier: WorkerRegistrationApplier } {
	const store = new InMemoryWorkerDirectoryStore();
	return { store, applier: new WorkerRegistrationApplier(store) };
}

describe('WorkerRegistrationApplier', () => {
	it('registers with the date of the command', async () => {
		const { store, applier } = make();
		expect((await applier.apply(register())).exitCode).toBe(WORKER_APPLY_EXIT.done);
		const entry = await store.get('mac');
		expect(entry?.registration.registeredAt).toBe('2026-12-25T10:00:00Z');
		expect(entry?.entry).toBe('p1');
		expect(entry?.registration.flows).toEqual([{ flow: 'build', project: 'app' }]);
	});

	it('an older register is a no-op', async () => {
		const { store, applier } = make();
		await applier.apply(register({ at: '2026-12-25T10:00:00Z' }));
		const result = await applier.apply(register({ at: '2026-12-25T09:00:00Z', entry: 'p0', body: body([['other', 'x']]) }));
		expect(result.exitCode).toBe(0);
		expect((await store.get('mac'))?.entry).toBe('p1');
	});

	it('the same entry twice is a no-op', async () => {
		const { store, applier } = make();
		await applier.apply(register());
		const before = store.snapshot();
		expect((await applier.apply(register())).message).toMatch(/already applied/);
		expect(store.snapshot()).toEqual(before);
	});

	it('a newer register replaces', async () => {
		const { store, applier } = make();
		await applier.apply(register());
		await applier.apply(register({ at: '2026-12-25T11:00:00Z', entry: 'p2', body: body([['test', 'app']]) }));
		expect((await store.get('mac'))?.registration.flows).toEqual([{ flow: 'test', project: 'app' }]);
	});

	it('unregister removes; an unregister older than the registration is a no-op', async () => {
		const { store, applier } = make();
		await applier.apply(register({ at: '2026-12-25T10:00:00Z' }));
		await applier.apply(unregister({ at: '2026-12-25T09:00:00Z', entry: 'u0' }));
		expect(await store.get('mac')).toBeDefined();
		await applier.apply(unregister({ at: '2026-12-25T11:00:00Z', entry: 'u1' }));
		expect(await store.get('mac')).toBeUndefined();
		expect((await store.getRemoval('mac'))?.entry).toBe('u1');
	});

	it('a register older than the removal does not bring the machine back', async () => {
		const { store, applier } = make();
		await applier.apply(unregister({ at: '2026-12-25T11:00:00Z', entry: 'u1' }));
		await applier.apply(register({ at: '2026-12-25T10:00:00Z' }));
		expect(await store.get('mac')).toBeUndefined();
		await applier.apply(register({ at: '2026-12-25T12:00:00Z', entry: 'p3' }));
		expect(await store.get('mac')).toBeDefined();
	});

	it('refuses an unsupported schema with exit 4, before reading the rest', async () => {
		const { applier } = make();
		const result = await applier.apply(register({ schema: '2', machine: undefined }));
		expect(result.exitCode).toBe(WORKER_APPLY_EXIT.unsupported);
		expect(result.message).toMatch(/Fix: update flow/);
	});

	it.each([
		['unknown operation', register({ operation: 'drop' })],
		['missing schema', register({ schema: undefined })],
		['bad schema', register({ schema: 'x' })],
		['bad machine', register({ machine: 'a b' })],
		['missing machine', register({ machine: undefined })],
		['bad date', register({ at: '2026-12-25' })],
		['impossible date', register({ at: '2026-13-45T10:00:00Z' })],
		['bad entry', register({ entry: 'a b' })],
		['missing body', register({ body: undefined })],
		['body not json', register({ body: 'nope' })],
		['body with an unknown key', register({ body: '{"version":"1","flows":[],"x":1}' })],
		['body too large', register({ body: body([['f', 'p'.repeat(5000)]]) })],
		['unregister with stdin', unregister({ body: '{}' })],
	])('refuses (exit 3): %s', async (_name, request) => {
		const { store, applier } = make();
		const result = await applier.apply(request);
		expect(result.exitCode).toBe(WORKER_APPLY_EXIT.refused);
		expect(store.snapshot()).toEqual({ entries: [], removals: [] });
	});

	it('a store failure is exit 1 with a fix', async () => {
		const { store, applier } = make();
		store.failNextPut();
		const result = await applier.apply(register());
		expect(result.exitCode).toBe(WORKER_APPLY_EXIT.failed);
		expect(result.message).toMatch(/Fix:/);
	});

	it('replaying the same entries in the same order twice gives the same state', async () => {
		const requests = [register(), register({ at: '2026-12-25T11:00:00Z', entry: 'p2' }), unregister({ at: '2026-12-25T12:00:00Z', entry: 'u1' }), register({ machine: 'win', entry: 'p4' })];
		const { store, applier } = make();
		for (const request of requests) await applier.apply(request);
		const once = store.snapshot();
		for (const request of requests) await applier.apply(request);
		expect(store.snapshot()).toEqual(once);
	});

	it('register/unregister interleavings converge whatever the arrival order', async () => {
		let seed = 42;
		const next = (bound: number): number => {
			seed = (seed * 1664525 + 1013904223) % 4294967296;
			return seed % bound;
		};
		const at = (second: number): string => `2026-12-25T10:00:${String(second).padStart(2, '0')}Z`;
		const requests: WorkerApplyRequest[] = [];
		for (let index = 0; index < 8; index += 1) {
			const second = next(6);
			const machine = next(2) === 0 ? 'mac' : 'win';
			requests.push(
				next(3) === 0
					? unregister({ machine, at: at(second), entry: `u${String(index)}` })
					: register({ machine, at: at(second), entry: `p${String(index)}`, body: body([[`f${String(next(3))}`, 'app']]) })
			);
		}
		const run = async (order: WorkerApplyRequest[]): Promise<unknown> => {
			const { store, applier } = make();
			for (const request of order) await applier.apply(request);
			const { entries, removals } = store.snapshot();
			// A removal mark matters only where no registration is kept.
			const kept = new Set(entries.map(entry => entry.machine));
			// Same content wins whatever the entry id: compare the registrations, not the ids.
			return { entries: entries.map(entry => entry.registration), removals: removals.filter(removal => !kept.has(removal.machine)).map(removal => [removal.machine, removal.at]) };
		};
		const reference = await run(requests);
		for (let round = 0; round < 25; round += 1) {
			const shuffled = [...requests];
			for (let index = shuffled.length - 1; index > 0; index -= 1) {
				const other = next(index + 1);
				[shuffled[index], shuffled[other]] = [shuffled[other] as WorkerApplyRequest, shuffled[index] as WorkerApplyRequest];
			}
			expect(await run(shuffled)).toEqual(reference);
		}
	});
});
