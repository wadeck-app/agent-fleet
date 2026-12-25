import { describe, expect, it } from 'vitest';

import type { WorkerEntry } from './WorkerDirectoryStore.js';
import { WorkerSelector } from './WorkerSelector.js';

function worker(machine: string, flows = [{ flow: 'probe', project: 'p' }]): WorkerEntry {
	return {
		machine,
		registration: { v: 1, kind: 'worker-registration', machine, version: '1', flows, registeredAt: '2026-12-25T08:00:00Z' },
	};
}

const select = (directory: WorkerEntry[], online: string[] = [], excluded: string[] = [], flow = 'probe', project = 'p') =>
	WorkerSelector.select({ directory, flow, project, online: new Set(online), excluded: new Set(excluded) });

describe('WorkerSelector', () => {
	it('is pending with the doc reason when nobody is registered for the flow in the project', () => {
		expect(select([])).toEqual({ kind: 'pending', reason: 'no registered worker can run probe in p' });
		expect(select([worker('a', [{ flow: 'probe', project: 'other' }])], ['a'])).toEqual({
			kind: 'pending',
			reason: 'no registered worker can run probe in p',
		});
	});

	it('picks an online worker, ties by machine name', () => {
		expect(select([worker('b'), worker('a')], ['a', 'b'])).toEqual({ kind: 'worker', worker: 'a', asleep: false });
	});

	it('prefers an online worker over an offline one that sorts first', () => {
		expect(select([worker('a'), worker('b')], ['b'])).toEqual({ kind: 'worker', worker: 'b', asleep: false });
	});

	it('picks an offline registered worker, ties by machine name, and says it is asleep', () => {
		expect(select([worker('b'), worker('a')])).toEqual({ kind: 'worker', worker: 'a', asleep: true });
	});

	it('ignores an online machine that is not a candidate', () => {
		expect(select([worker('a')], ['z'])).toEqual({ kind: 'worker', worker: 'a', asleep: true });
	});

	it('skips excluded workers, even online ones', () => {
		expect(select([worker('a'), worker('b')], ['a', 'b'], ['a'])).toEqual({ kind: 'worker', worker: 'b', asleep: false });
	});

	it('is pending with its own reason when every candidate was excluded', () => {
		expect(select([worker('a')], ['a'], ['a'])).toEqual({
			kind: 'pending',
			reason: 'every registered worker for probe was asked and did not answer',
		});
	});

	it('does not count an excluded machine that cannot run the flow as a candidate', () => {
		expect(select([worker('a', [{ flow: 'x', project: 'p' }])], [], ['a'])).toMatchObject({ reason: expect.stringContaining('no registered worker') });
	});

	it('does not change its inputs', () => {
		const directory = [worker('b'), worker('a')];
		const copy = structuredClone(directory);
		select(directory, ['a']);
		expect(directory).toEqual(copy);
	});
});
