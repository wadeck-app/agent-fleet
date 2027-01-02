import { describe, expect, it } from 'vitest';

import { buildDaemonHealth } from './DaemonHealth';

describe('buildDaemonHealth', () => {
	it('reports work in flight when the daemon is not idle', () => {
		expect(buildDaemonHealth({ isIdle: () => false, isDraining: () => false, activeExecutions: () => [] })).toEqual({
			status: 'ok',
			work_in_flight: true,
			active_executions: [],
			draining: false,
		});
	});

	it('reports no work in flight when idle, even with idle workers connected', () => {
		expect(buildDaemonHealth({ isIdle: () => true, isDraining: () => false, activeExecutions: () => [] }).work_in_flight).toBe(false);
	});

	it('reports draining', () => {
		expect(buildDaemonHealth({ isIdle: () => true, isDraining: () => true, activeExecutions: () => [] }).draining).toBe(true);
	});
});
