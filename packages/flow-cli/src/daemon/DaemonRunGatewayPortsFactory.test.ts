import { describe, expect, it, vi } from 'vitest';

import type { ResolvedProject } from '../config/ProjectScopeResolver.js';
import type { ExecutionState } from '../ipc/Protocol.js';
import { DaemonRunGatewayPortsFactory, type DaemonRunGatewayPortsDeps } from './DaemonRunGatewayPortsFactory.js';

const NOW = new Date('2026-12-25T12:00:00.000Z');

function makeDeps(overrides: Partial<DaemonRunGatewayPortsDeps> = {}): DaemonRunGatewayPortsDeps {
	return {
		configDir: '/cfg',
		registryDir: '/registry',
		runCommand: vi.fn(() => ({ type: 'execution_started', executionId: 'e1' })),
		executionStore: { exists: vi.fn(() => false), read: vi.fn() },
		waitForEnd: vi.fn(),
		now: () => NOW,
		...overrides,
	};
}

describe('DaemonRunGatewayPortsFactory', () => {
	it('sends the run to the daemon commands in-process and returns their answer', async () => {
		const deps = makeDeps();
		const ports = DaemonRunGatewayPortsFactory.create(deps);
		const command = { type: 'run', flowFile: 'f.yml' } as never;

		await expect(ports.send(command)).resolves.toEqual({ type: 'execution_started', executionId: 'e1' });
		expect(deps.runCommand).toHaveBeenCalledWith(command);
	});

	it('refuses an answer that is not a daemon response, with a fix', async () => {
		const ports = DaemonRunGatewayPortsFactory.create(makeDeps({ runCommand: () => 'oops' }));

		await expect(ports.send({ type: 'run' } as never)).rejects.toThrow(/not a daemon response.*Fix:/);
	});

	it('findRecord is undefined for an unknown execution and the stored record otherwise', () => {
		const record = { executionId: 'e1', status: 'completed' } as ExecutionState;
		const exists = vi.fn((id: string) => id === 'e1');
		const ports = DaemonRunGatewayPortsFactory.create(makeDeps({ executionStore: { exists, read: () => record } }));

		expect(ports.findRecord('e1')).toBe(record);
		expect(ports.findRecord('e2')).toBeUndefined();
	});

	it('hands the registry directory and the clock to the gateway', () => {
		const ports = DaemonRunGatewayPortsFactory.create(makeDeps());

		expect(ports.registryDir).toBe('/registry');
		expect(ports.now()).toBe(NOW);
	});

	it('refuses to resolve a flow in a project without a folder', () => {
		const ports = DaemonRunGatewayPortsFactory.create(makeDeps());
		const project = { id: 'ab12cd34', name: 'virtual' } as ResolvedProject;

		expect(() => ports.resolveFlow('fix-bug', project)).toThrow(/virtual.*no folder.*project paths add/s);
	});

	it('waitForEnd delegates to the injected waiter', async () => {
		const record = { executionId: 'e1', status: 'completed' } as ExecutionState;
		const waitForEnd = vi.fn(() => Promise.resolve(record));
		const ports = DaemonRunGatewayPortsFactory.create(makeDeps({ waitForEnd }));

		await expect(ports.waitForEnd('e1')).resolves.toBe(record);
		expect(waitForEnd).toHaveBeenCalledWith('e1');
	});
});
