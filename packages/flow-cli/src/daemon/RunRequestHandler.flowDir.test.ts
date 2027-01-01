/**
 * `context.flowDir` is the directory of the ORIGINAL flow file (the `flowFile` of the record), never the definitions snapshot
 * the run executes from. It reaches the worker in the assignment, resolves in the flow-level `env:` (rendered by the daemon),
 * and is the same for a waiting run started again after a daemon restart.
 *
 * REAL CommandHandler, execution store, validator and pool provider (temp folders); only the worker pool is a stub.
 */
import { DefinitionSnapshotStore, FlowDefinitionResolver, definitionsDirOf, executionsDirOf } from 'flow-core';
import * as yaml from 'js-yaml';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { ExecutionState } from '../ipc/Protocol';
import { ExecutionStore } from '../storage/ExecutionStore';
import type { CommandHandler } from './CommandHandler';
import { TrackedCommandHandler, createMockWorkerPool, registerFolderAsProject } from './CommandHandlerTestHarness';

interface Assign {
	type: string;
	stepId: string;
	stepConfig: { env?: Record<string, string> };
	executionContext: { executionId: string; flowDir?: string };
}

describe('RunRequestHandler -- context.flowDir', () => {
	let tmpDir: string;
	let daemonDir: string;
	let poolDir: string;
	let flowsDir: string;
	let flowFile: string;
	let disposeProject: () => void;
	let handlers: CommandHandler[];
	let pool: ReturnType<typeof createMockWorkerPool>;
	let store: ExecutionStore;

	function flowObject(): Record<string, unknown> {
		return {
			id: 'dir-flow',
			version: '1.0.0',
			name: 'Dir Flow',
			description: 'x',
			inputs: {},
			workspace: { provider: 'pool', dir: poolDir.replace(/\\/g, '/'), prefix: 'ws-', count: 1 },
			env: { FLOW_DIR: '${{ context.flowDir }}' },
			steps: [{ id: 'only', name: 'Only', type: 'script', script: 'echo ${{ context.flowDir }}' }],
		};
	}

	function writeFlow(): string {
		const poolPath = poolDir.replace(/\\/g, '/');
		const text = [
			'id: dir-flow',
			'version: "1.0.0"',
			'name: Dir Flow',
			'description: x',
			'inputs: {}',
			`workspace: { provider: pool, dir: "${poolPath}", prefix: ws-, count: 1 }`,
			'env:',
			'  FLOW_DIR: "${{ context.flowDir }}"',
			'steps:',
			'  - id: only',
			'    name: Only',
			'    type: script',
			'    script: echo ${{ context.flowDir }}',
			'',
		].join('\n');
		fs.writeFileSync(flowFile, text);
		return text;
	}

	function newHandler(): CommandHandler {
		const handler = new TrackedCommandHandler(daemonDir, pool as never, pool as never, undefined, store);
		handlers.push(handler);
		return handler;
	}

	function assigns(): Assign[] {
		return pool.send.mock.calls.map(call => call[1] as Assign).filter(message => message.type === 'assign');
	}

	beforeEach(async () => {
		tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'run-flowdir-')));
		({ dispose: disposeProject } = await registerFolderAsProject(tmpDir));
		daemonDir = path.join(tmpDir, 'daemon');
		fs.mkdirSync(path.join(daemonDir, 'executions'), { recursive: true });
		fs.mkdirSync(path.join(daemonDir, 'logs'), { recursive: true });
		poolDir = path.join(tmpDir, 'pool');
		fs.mkdirSync(path.join(poolDir, 'ws-1'), { recursive: true });
		flowsDir = path.join(tmpDir, 'outside-repo', 'flows');
		fs.mkdirSync(flowsDir, { recursive: true });
		flowFile = path.join(flowsDir, 'dir-flow.yml');
		handlers = [];
		store = new ExecutionStore(executionsDirOf(daemonDir));
		pool = createMockWorkerPool();
		pool.send.mockReturnValue(true);
		pool.getIdle.mockReturnValue({});
		vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
	});

	afterEach(() => {
		for (const handler of handlers) {
			handler.stopBackgroundWork();
		}
		disposeProject();
		vi.restoreAllMocks();
		fs.rmSync(tmpDir, { recursive: true, force: true });
	});

	it('sends the directory of the flow file to the worker and resolves it in the flow-level env', async () => {
		writeFlow();
		const handler = newHandler();

		const response = await handler.handleRun({ type: 'run', flowFile, cwd: tmpDir } as never);
		if (response.type !== 'execution_started') {
			throw new Error(`expected execution_started, got ${JSON.stringify(response)}`);
		}
		handler.tryDispatch();

		const [assign] = assigns();
		expect(assign?.executionContext.flowDir).toBe(flowsDir);
		// Rendered by the daemon once per run (the flow's env: is merged into every step)
		expect(assign?.stepConfig.env).toEqual({ FLOW_DIR: flowsDir });
		expect(store.read(response.executionId).flowFile).toBe(flowFile);
		expect(flowsDir).not.toContain(definitionsDirOf(daemonDir));
	});

	it('renders context.executionId in the flow-level env with the own id of each of two runs of one flow', async () => {
		fs.writeFileSync(flowFile, writeFlow().replace('${{ context.flowDir }}"', '${{ context.executionId }}"'));
		const handler = newHandler();

		const ids: string[] = [];
		for (let run = 0; run < 2; run++) {
			const response = await handler.handleRun({ type: 'run', flowFile, cwd: tmpDir } as never);
			if (response.type !== 'execution_started') {
				throw new Error(`expected execution_started, got ${JSON.stringify(response)}`);
			}
			ids.push(response.executionId);
			// The pool holds one folder: free it for the second run
			handler.tryDispatch();
		}

		expect(ids[0]).not.toBe(ids[1]);
		for (const assign of assigns()) {
			expect(assign.stepConfig.env).toEqual({ FLOW_DIR: assign.executionContext.executionId });
		}
	});

	it('runs a flow id of a flows.yml kept outside the repository (entry reached through a relative include): flowDir is the directory of that flows.yml', async () => {
		const configFolder = path.join(tmpDir, 'registry', 'projects', 'ab12cd34', 'flow', 'config');
		fs.mkdirSync(path.join(configFolder, 'shared'), { recursive: true });
		const { id: _id, ...entry } = flowObject();
		// The include is resolved against the directory of the flows.yml that names it
		fs.writeFileSync(path.join(configFolder, 'shared', 'factory.yml'), yaml.dump({ 'dir-flow': entry }));
		const registryFile = path.join(configFolder, 'flows.yml');
		fs.writeFileSync(registryFile, yaml.dump({ includes: ['shared/factory.yml'] }));
		const handler = newHandler();

		const response = await handler.handleRun({
			type: 'run',
			flowFile: registryFile,
			flowId: 'dir-flow',
			registered: true,
			cwd: tmpDir,
		} as never);
		if (response.type !== 'execution_started') {
			throw new Error(`expected execution_started, got ${JSON.stringify(response)}`);
		}
		handler.tryDispatch();

		const [assign] = assigns();
		expect(assign?.executionContext.flowDir).toBe(configFolder);
		expect(assign?.stepConfig.env).toEqual({ FLOW_DIR: configFolder });
		expect(store.read(response.executionId).flowFile).toBe(registryFile);
	});

	it('gives a waiting run started again after a daemon restart the directory of the original file, not of its snapshot', async () => {
		const text = writeFlow();
		const resolver = new FlowDefinitionResolver(new DefinitionSnapshotStore(definitionsDirOf(daemonDir)));
		const resolved = resolver.forFile({ flowId: 'dir-flow', flow: flowObject() as never, text, label: flowFile });
		resolved.commit();
		const startedAt = '2026-01-01T00:00:01.000Z';
		const state: ExecutionState = {
			executionId: 'aaaa1111',
			flowFile,
			flowId: 'dir-flow',
			status: 'queued',
			currentSteps: [],
			startedAt,
			completedAt: null,
			steps: { only: { status: 'pending' } },
			flowVersion: resolved.version,
			definitionHash: resolved.hash,
			definitionSnapshot: resolved.definitionSnapshot,
			versionChoice: 'file',
			workspaceWait: { since: startedAt, message: 'was waiting', run: { type: 'run', flowFile, cwd: tmpDir } },
		};
		fs.writeFileSync(path.join(executionsDirOf(daemonDir), 'aaaa1111.json'), JSON.stringify(state));
		// The file is gone and changed on disk: the run must not depend on it any more, only its directory name is kept.
		fs.rmSync(flowFile);
		const handler = newHandler();
		store.reconcileInterruptedExecutions();

		await handler.resumeWaitingExecutions(() => undefined);
		await vi.waitFor(() => expect(store.read('aaaa1111').workspaceWait).toBeUndefined());
		handler.tryDispatch();

		const [assign] = assigns();
		expect(assign?.executionContext.flowDir).toBe(flowsDir);
		expect(assign?.executionContext.flowDir).not.toContain('definitions');
	});
});
