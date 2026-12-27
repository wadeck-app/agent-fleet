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
	by: 'uuid-a',
	body: body(),
	...overrides,
});

const unregister = (overrides: Partial<WorkerApplyRequest> = {}): WorkerApplyRequest => register({ operation: 'unregister', body: undefined, ...overrides });

function make(): { store: InMemoryWorkerDirectoryStore; applier: WorkerRegistrationApplier } {
	const store = new InMemoryWorkerDirectoryStore();
	return { store, applier: new WorkerRegistrationApplier(store) };
}

describe('WorkerRegistrationApplier', () => {
	// machine kills an applier after 30 s (cmdTimeoutMs): the apply itself is a pure state write, far below that.
	it('applies a registration in well under a second (pure state write, no I/O but the store)', async () => {
		const { applier } = make();
		const started = performance.now();
		const result = await applier.apply(register());
		expect(result.exitCode).toBe(0);
		expect(performance.now() - started).toBeLessThan(1000);
	});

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
		['missing by', register({ by: undefined })],
		['bad by', register({ by: 'a b' })],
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

	describe('ownership of a name (--by)', () => {
		const uuid = '14695579-c70a-44ea-9831-5284c05ea5a2';

		it('the first register binds the name to its --by', async () => {
			const { store, applier } = make();
			await applier.apply(register({ by: uuid }));
			expect((await store.get('mac'))?.by).toBe(uuid);
		});

		it('a register or unregister of another --by is refused (exit 3) with the owner, and changes nothing', async () => {
			const { store, applier } = make();
			await applier.apply(register({ by: 'uuid-a' }));
			const before = store.snapshot();
			for (const request of [register({ by: 'uuid-b', at: '2026-12-25T12:00:00Z', entry: 'x1' }), unregister({ by: 'uuid-b', at: '2026-12-25T12:00:00Z', entry: 'x2' })]) {
				const result = await applier.apply(request);
				expect(result.exitCode).toBe(WORKER_APPLY_EXIT.refused);
				expect(result.message).toBe('mac is registered by uuid-a: only that machine can change it.');
			}
			expect(store.snapshot()).toEqual(before);
		});

		it('the same --by keeps working: newest wins, idempotent on the entry, unregister allowed', async () => {
			const { store, applier } = make();
			await applier.apply(register());
			await applier.apply(register({ at: '2026-12-25T11:00:00Z', entry: 'p2', body: body([['test', 'app']]) }));
			expect((await store.get('mac'))?.registration.flows).toEqual([{ flow: 'test', project: 'app' }]);
			expect((await applier.apply(register({ at: '2026-12-25T11:00:00Z', entry: 'p2', body: body([['test', 'app']]) }))).message).toMatch(/already applied/);
			expect((await applier.apply(unregister({ at: '2026-12-25T12:00:00Z', entry: 'u1' }))).message).toMatch(/unregistered/);
		});

		it('a removal mark keeps the owner: another --by cannot take the removed name', async () => {
			const { store, applier } = make();
			await applier.apply(register());
			await applier.apply(unregister({ at: '2026-12-25T11:00:00Z', entry: 'u1' }));
			expect((await store.getRemoval('mac'))?.by).toBe('uuid-a');
			const result = await applier.apply(register({ by: 'uuid-b', at: '2026-12-25T13:00:00Z', entry: 'x1' }));
			expect(result.exitCode).toBe(WORKER_APPLY_EXIT.refused);
			expect((await applier.apply(register({ at: '2026-12-25T13:00:00Z', entry: 'p3' }))).exitCode).toBe(0);
		});

		it('two names are owned independently', async () => {
			const { store, applier } = make();
			await applier.apply(register({ by: 'uuid-a' }));
			expect((await applier.apply(register({ machine: 'win', by: 'uuid-b', entry: 'p2' }))).exitCode).toBe(0);
			expect((await store.get('win'))?.by).toBe('uuid-b');
		});

		it('an entry written before --by is unbound: the next applied register binds it', async () => {
			const { store, applier } = make();
			await store.put({ machine: 'mac', registration: { v: 1, kind: 'worker-registration', machine: 'mac', version: '1.0', flows: [], registeredAt: '2026-12-25T09:00:00Z' }, entry: 'old' });
			expect((await applier.apply(register({ by: 'uuid-b' }))).exitCode).toBe(0);
			expect((await store.get('mac'))?.by).toBe('uuid-b');
			expect((await applier.apply(register({ by: 'uuid-a', at: '2026-12-25T11:00:00Z', entry: 'p2' }))).exitCode).toBe(WORKER_APPLY_EXIT.refused);
		});

		it('replaying the same log twice gives the same state, refusals included', async () => {
			const requests = [register(), register({ by: 'uuid-b', entry: 'x1', at: '2026-12-25T11:00:00Z' }), unregister({ at: '2026-12-25T12:00:00Z', entry: 'u1' }), register({ by: 'uuid-b', entry: 'x2', at: '2026-12-25T13:00:00Z' })];
			const { store, applier } = make();
			const first: number[] = [];
			for (const request of requests) first.push((await applier.apply(request)).exitCode);
			const once = store.snapshot();
			const second: number[] = [];
			for (const request of requests) second.push((await applier.apply(request)).exitCode);
			expect(first).toEqual([0, 3, 0, 3]);
			expect(second).toEqual(first);
			expect(store.snapshot()).toEqual(once);
		});

		it('interleavings of one owner converge whatever the arrival order', async () => {
			const requests = [
				register({ entry: 'p1', at: '2026-12-25T10:00:01Z' }),
				register({ entry: 'p2', at: '2026-12-25T10:00:03Z', body: body([['test', 'app']]) }),
				unregister({ entry: 'u1', at: '2026-12-25T10:00:02Z' }),
				unregister({ entry: 'u2', at: '2026-12-25T10:00:04Z' }),
			];
			const permutations = (items: WorkerApplyRequest[]): WorkerApplyRequest[][] =>
				items.length <= 1 ? [items] : items.flatMap((item, index) => permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(rest => [item, ...rest]));
			const states = new Set<string>();
			for (const order of permutations(requests)) {
				const { store, applier } = make();
				for (const request of order) await applier.apply(request);
				const { entries, removals } = store.snapshot();
				const kept = new Set(entries.map(entry => entry.machine));
				states.add(JSON.stringify({ entries: entries.map(entry => [entry.registration, entry.by]), removals: removals.filter(removal => !kept.has(removal.machine)).map(removal => [removal.machine, removal.at, removal.by]) }));
			}
			expect(states.size).toBe(1);
		});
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
