import { describe, expect, it } from 'vitest';

import type { FlowReference } from '../cli/commands/FlowReference.js';
import { ProjectScopeError, type ResolvedProject } from '../config/ProjectScopeResolver.js';
import type { ClientCommand, DaemonResponse, ExecutionState } from '../ipc/Protocol.js';
import { DaemonRunGateway, type DaemonRunGatewayPorts } from './DaemonRunGateway.js';
import type { RunStartRequest } from './RunGateway.js';
import { RunStartError } from './RunStartError.js';

type RunCommand = Extract<ClientCommand, { type: 'run' }>;

const NOW = new Date('2026-12-25T12:00:00.000Z');
const PROJECT = { id: 'ab12cd34', name: 'todo', path: '/work/todo', source: 'flag', via: '--project' } as ResolvedProject;

function request(overrides: Partial<RunStartRequest> = {}): RunStartRequest {
	return {
		flow: 'fix-bug',
		project: 'todo',
		params: { title: 'Fix it' },
		requester: 'task-owner',
		requestId: 'k1',
		ref: { kind: 'task', id: 'k1' },
		...overrides,
	};
}

function record(overrides: Partial<ExecutionState>): ExecutionState {
	return { executionId: 'e1', status: 'running', ...overrides } as ExecutionState;
}

interface Harness {
	gateway: DaemonRunGateway;
	sent: RunCommand[];
	records: Map<string, ExecutionState>;
	ports: DaemonRunGatewayPorts;
}

function harness(overrides: Partial<DaemonRunGatewayPorts> = {}): Harness {
	const sent: RunCommand[] = [];
	const records = new Map<string, ExecutionState>();
	const byRequestId = new Map<string, string>();
	const ports: DaemonRunGatewayPorts = {
		// Idempotent on requestId like the real daemon (RunIdempotencyCache).
		send: async command => {
			sent.push(command);
			let executionId = byRequestId.get(command.requestId ?? '');
			if (executionId === undefined) {
				executionId = `exec${byRequestId.size + 1}`;
				byRequestId.set(command.requestId ?? '', executionId);
			}
			return { type: 'execution_started', executionId };
		},
		resolveProject: () => PROJECT,
		resolveFlow: (ref): FlowReference => {
			const [flowId, flowVersion] = ref.split('@');
			return { kind: 'registered', flowFile: '/work/todo/.flow/flows.yml', flowId: flowId!, flowVersion };
		},
		findRecord: id => records.get(id),
		waitForEnd: async id => {
			const found = records.get(id);
			if (found === undefined) {
				throw new Error(`no record ${id}`);
			}
			return found;
		},
		registryDir: '/reg',
		now: () => NOW,
		...overrides,
	};
	return { gateway: new DaemonRunGateway(ports), sent, records, ports };
}

describe('DaemonRunGateway.start', () => {
	it('sends a registered run with the request fields, requestId and an origin naming the requester', async () => {
		const { gateway, sent } = harness();
		const result = await gateway.start(request({ flow: 'fix-bug@1.2.0' }));
		expect(result).toEqual({ executionId: 'exec1' });
		expect(sent).toEqual([
			{
				type: 'run',
				flowFile: '/work/todo/.flow/flows.yml',
				flowId: 'fix-bug',
				registered: true,
				flowVersion: '1.2.0',
				inputs: { title: 'Fix it' },
				cwd: '/work/todo',
				projectRef: 'ab12cd34',
				registryDir: '/reg',
				requestId: 'k1',
				origin: {
					tool: 'flow-request:task-owner',
					at: NOW.toISOString(),
					projectId: 'ab12cd34',
					projectName: 'todo',
				},
			},
		]);
	});

	it('omits flowVersion when the flow has none (latest)', async () => {
		const { gateway, sent } = harness();
		await gateway.start(request());
		expect(sent[0]).not.toHaveProperty('flowVersion');
	});

	it('returns the same execution for a second start with the same requestId', async () => {
		const { gateway } = harness();
		const first = await gateway.start(request());
		const second = await gateway.start(request());
		const other = await gateway.start(request({ requestId: 'k2' }));
		expect(second).toEqual(first);
		expect(other.executionId).not.toBe(first.executionId);
	});

	describe('refusals', () => {
		const refused = async (h: Harness): Promise<RunStartError> => {
			const err = await h.gateway.start(request()).then(
				() => undefined,
				(e: unknown) => e
			);
			expect(err).toBeInstanceOf(RunStartError);
			return err as RunStartError;
		};
		const daemonError = (code: string, message: string, detail?: string): DaemonResponse => ({
			type: 'error',
			code,
			message,
			...(detail === undefined ? {} : { detail }),
		});

		it.each(['FLOW_NOT_FOUND', 'FLOW_VERSION_NOT_FOUND', 'FLOW_VERSION_INVALID'])(
			'maps the daemon code %s to unknown-flow',
			async code => {
				const h = harness({ send: async () => daemonError(code, 'No such flow.') });
				const err = await refused(h);
				expect(err.kind).toBe('unknown-flow');
				expect(err.reason).toContain('No such flow.');
				expect(err.fix).not.toBe('');
			}
		);

		it.each(['NO_PROJECT_IN_SCOPE', 'PROJECT_NOT_FOUND'])(
			'maps PROJECT_RESOLUTION_FAILED/%s from the daemon to unknown-project',
			async detail => {
				const h = harness({ send: async () => daemonError('PROJECT_RESOLUTION_FAILED', 'No project.', detail) });
				expect((await refused(h)).kind).toBe('unknown-project');
			}
		);

		it.each(['NO_PROJECT_IN_SCOPE', 'PROJECT_NOT_FOUND'] as const)(
			'maps a %s found while resolving the project to unknown-project, without contacting the daemon',
			async code => {
				const h = harness({
					resolveProject: () => {
						throw new ProjectScopeError(code, 'Project "todo" is not registered. Register it.');
					},
				});
				const err = await refused(h);
				expect(err.kind).toBe('unknown-project');
				expect(err.reason).toContain('not registered');
				expect(h.sent).toHaveLength(0);
			}
		);

		it('maps a flow reference the registry cannot resolve to unknown-flow, without contacting the daemon', async () => {
			const h = harness({ resolveFlow: () => ({ kind: 'error', error: 'No registered flow "x".' }) });
			const err = await refused(h);
			expect(err.kind).toBe('unknown-flow');
			expect(err.reason).toContain('No registered flow');
			expect(h.sent).toHaveLength(0);
		});

		it('refuses a flow written like a file path, never running a file', async () => {
			const h = harness();
			const err = await h.gateway.start(request({ flow: '../evil.yml' })).catch((e: unknown) => e);
			expect(err).toBeInstanceOf(RunStartError);
			expect((err as RunStartError).kind).toBe('unknown-flow');
			expect(h.sent).toHaveLength(0);
		});

		it('refuses a reference that resolved to a local file', async () => {
			const h = harness({ resolveFlow: () => ({ kind: 'file', flowFile: '/work/todo/fix-bug' }) });
			expect((await refused(h)).kind).toBe('unknown-flow');
			expect(h.sent).toHaveLength(0);
		});
	});

	describe('unmapped failures throw loudly', () => {
		it('daemon error with another code', async () => {
			const h = harness({ send: async () => ({ type: 'error', code: 'VALIDATION_FAILED', message: 'Bad step.' }) });
			const err = await h.gateway.start(request()).catch((e: unknown) => e);
			expect(err).toBeInstanceOf(Error);
			expect(err).not.toBeInstanceOf(RunStartError);
			expect((err as Error).message).toContain('VALIDATION_FAILED');
			expect((err as Error).message).toContain('Bad step.');
		});

		it('PROJECT_RESOLUTION_FAILED with another detail', async () => {
			const h = harness({
				send: async () => ({ type: 'error', code: 'PROJECT_RESOLUTION_FAILED', message: 'Two.', detail: 'AMBIGUOUS_PROJECT' }),
			});
			const err = await h.gateway.start(request()).catch((e: unknown) => e);
			expect(err).not.toBeInstanceOf(RunStartError);
			expect((err as Error).message).toContain('AMBIGUOUS_PROJECT');
		});

		it('another project resolution error', async () => {
			const h = harness({
				resolveProject: () => {
					throw new ProjectScopeError('REGISTRY_ERROR', 'Registry unreadable.');
				},
			});
			const err = await h.gateway.start(request()).catch((e: unknown) => e);
			expect(err).toBeInstanceOf(ProjectScopeError);
		});

		it('a project without a folder', async () => {
			const { path: _path, ...virtual } = PROJECT;
			const h = harness({ resolveProject: () => virtual as ResolvedProject });
			const err = await h.gateway.start(request()).catch((e: unknown) => e);
			expect(err).not.toBeInstanceOf(RunStartError);
			expect((err as Error).message).toContain('todo');
		});

		it('a daemon answer that is not execution_started', async () => {
			const h = harness({ send: async () => ({ type: 'execution_cancelled', executionId: 'e', alreadyCancelled: false }) });
			const err = await h.gateway.start(request()).catch((e: unknown) => e);
			expect((err as Error).message).toContain('execution_cancelled');
		});

		it('contact failure is passed on unchanged', async () => {
			const failure = new Error('Failed to contact the daemon');
			const h = harness({ send: async () => Promise.reject(failure) });
			await expect(h.gateway.start(request())).rejects.toBe(failure);
		});
	});
});

describe('DaemonRunGateway.awaitEnd', () => {
	it('completed', async () => {
		const h = harness();
		h.records.set('e1', record({ status: 'completed' }));
		expect(await h.gateway.awaitEnd('e1')).toEqual({ status: 'completed' });
	});

	it('failed carries lastError', async () => {
		const h = harness();
		h.records.set('e1', record({ status: 'failed', lastError: 'step build failed' }));
		expect(await h.gateway.awaitEnd('e1')).toEqual({ status: 'failed', lastError: 'step build failed' });
	});

	it('failed with endReason cancelled is cancelled', async () => {
		const h = harness();
		h.records.set('e1', record({ status: 'failed', endReason: 'cancelled', lastError: 'cancelled by user' }));
		expect(await h.gateway.awaitEnd('e1')).toEqual({ status: 'cancelled', lastError: 'cancelled by user' });
	});

	it('throws when the wait returns a record that has not ended', async () => {
		const h = harness({ waitForEnd: async () => record({ status: 'running' }) });
		await expect(h.gateway.awaitEnd('e1')).rejects.toThrow(/running/);
	});

	it('passes a wait failure on unchanged', async () => {
		const failure = new Error('daemon stopped');
		const h = harness({ waitForEnd: async () => Promise.reject(failure) });
		await expect(h.gateway.awaitEnd('e1')).rejects.toBe(failure);
	});
});

describe('DaemonRunGateway.statusOf', () => {
	it('unknown when no record exists', async () => {
		expect(await harness().gateway.statusOf('nope')).toEqual({ state: 'unknown' });
	});

	it.each(['queued', 'running', 're-queued'] as const)('running for status %s', async status => {
		const h = harness();
		h.records.set('e1', record({ status }));
		expect(await h.gateway.statusOf('e1')).toEqual({ state: 'running' });
	});

	it('ended with the same shape as awaitEnd', async () => {
		const h = harness();
		h.records.set('e1', record({ status: 'failed', endReason: 'cancelled', lastError: 'cancelled by user' }));
		h.records.set('e2', record({ status: 'completed' }));
		expect(await h.gateway.statusOf('e1')).toEqual({
			state: 'ended',
			end: { status: 'cancelled', lastError: 'cancelled by user' },
		});
		expect(await h.gateway.statusOf('e2')).toEqual({ state: 'ended', end: { status: 'completed' } });
	});

	it('throws on a status it does not know', async () => {
		const h = harness();
		h.records.set('e1', record({ status: 'weird' as ExecutionState['status'] }));
		await expect(h.gateway.statusOf('e1')).rejects.toThrow(/weird/);
	});
});
