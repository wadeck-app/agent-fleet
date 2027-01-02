import type { StepPlacement } from 'extension-points';
import { ProjectIdentity } from 'flow-core';
import type { ExecutionState } from 'flow-core';
import { ProjectRegistryFixture } from 'flow-core/testing';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { FlowEventMapper } from '../events/FlowEventMapper.js';
import { DeclaredGuarantees } from './DeclaredGuarantees.js';
import { ExecutionCanceller, type ExecutionCancellerParts } from './ExecutionCanceller.js';
import { ExecutionPauser, type ExecutionPauserParts } from './ExecutionPauser.js';
import { DefaultWorkerAcceptance } from './StepRouter.js';
import { explainDefaultRefusal } from './WorkerRefusal.js';
import type { RegisteredWorker } from './WorkerRegistry.js';
import type { WorkerSourceEntry } from './WorkerSourceRegistry.js';

const NOW = 'aaaaaaaa';
const FORMER = '11111111';
const OTHER = 'bbbbbbbb';
const EXECUTION = 'abcd1234';

function setup(): { fixture: ProjectRegistryFixture; identity: ProjectIdentity } {
	const fixture = new ProjectRegistryFixture().write([
		{ id: NOW, name: 'shop', formerIds: [FORMER] },
		{ id: OTHER, name: 'blog' },
	]);
	return { fixture, identity: new ProjectIdentity(fixture.registryDir) };
}

async function sandboxSource(projects: string, identity: ProjectIdentity, logged: string[] = []) {
	const entry = {
		sourceId: 'sbx',
		provider: 'x',
		labels: [],
		maxWorkers: 1,
		plugin: 'p.x',
		options: { projects },
	} as unknown as WorkerSourceEntry;
	const declared = new DeclaredGuarantees(
		{ list: () => [entry] },
		{ declaredGuarantees: async () => ['fs=confined'] },
		message => logged.push(message),
		identity
	);
	await declared.refresh();
	return declared;
}

describe('DeclaredGuarantees with a former project id', () => {
	it.each([
		[FORMER, NOW],
		[NOW, FORMER],
	])('a source listing %s serves the run of project %s', async (listed, ofRun) => {
		const declared = await sandboxSource(listed, setup().identity);

		expect(declared.providersOfAllForProject(['fs=confined'], ofRun)).toEqual({ serving: ['sbx'], elsewhere: [] });
		expect(declared.providersOfAllForProject(['fs=confined'], OTHER)).toEqual({ serving: [], elsewhere: ['sbx'] });
	});

	it('stays confined and says why when the registry cannot be read', async () => {
		const { fixture, identity } = setup();
		const logged: string[] = [];
		const declared = await sandboxSource(FORMER, identity, logged);
		writeFileSync(join(fixture.registryDir, 'registry.json'), '{ not json');

		expect(declared.providersOfAllForProject(['fs=confined'], NOW).serving).toEqual(['sbx']);
		expect(logged.join('\n')).toMatch(/registry\.json/);
	});
});

describe('worker acceptance with a former project id', () => {
	const step: StepPlacement = { stepId: 's1', labels: [], requiresUserInterface: false, projectId: NOW };
	const worker = {
		ephemeral: false,
		labels: [],
		shellCapabilities: [],
		hasUserInterface: false,
		attachedProjectIds: [FORMER],
	} as unknown as RegisteredWorker;

	it('takes the step of the renamed project, and no other', () => {
		const { identity } = setup();
		const acceptance = new DefaultWorkerAcceptance(identity);

		expect(acceptance.accepts({ step, worker })).toBe(true);
		expect(explainDefaultRefusal(step, worker, identity)).toBeUndefined();
		expect(acceptance.accepts({ step: { ...step, projectId: OTHER }, worker })).toBe(false);
	});
});

describe('cancel and pause selected by project, on a record with a former id', () => {
	const record = {
		executionId: EXECUTION,
		projectId: FORMER,
		status: 'completed',
		endReason: 'cancelled',
		paused: { since: '2026-12-01T00:00:00.000Z' },
	} as unknown as ExecutionState;
	const store = { exists: () => true, read: () => record };
	const executions = { resumable: () => undefined, isActive: () => false };

	it('cancels with the current id and refuses another project', () => {
		const canceller = new ExecutionCanceller({
			identity: setup().identity,
			store,
			executions,
		} as unknown as ExecutionCancellerParts);

		expect(canceller.cancel(EXECUTION, NOW)).toMatchObject({ type: 'execution_cancelled' });
		expect(canceller.cancel(EXECUTION, OTHER)).toMatchObject({ code: 'PROJECT_MISMATCH' });
	});

	it('pauses with the current id and refuses another project', () => {
		const pauser = new ExecutionPauser({
			identity: setup().identity,
			store,
			executions,
		} as unknown as ExecutionPauserParts);

		expect(pauser.pause(EXECUTION, undefined, NOW)).toMatchObject({ code: 'EXECUTION_ALREADY_PAUSED' });
		expect(pauser.pause(EXECUTION, undefined, OTHER)).toMatchObject({ code: 'PROJECT_MISMATCH' });
	});
});

describe('events of a record with a former project id', () => {
	it('publish the current id', () => {
		const published: unknown[] = [];
		const mapper = new FlowEventMapper(
			{ publish: (_event: unknown, payload: unknown) => published.push(payload) } as never,
			err => {
				throw err;
			},
			setup().identity
		);

		mapper.onTransition({
			kind: 'execution-started',
			state: { executionId: EXECUTION, flowId: 'f', projectId: FORMER, steps: {} } as unknown as ExecutionState,
		} as never);

		expect(published).toEqual([expect.objectContaining({ projectId: NOW })]);
	});
});
