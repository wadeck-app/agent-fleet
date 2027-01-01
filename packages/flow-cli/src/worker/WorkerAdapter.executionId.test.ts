/** `${{ context.executionId }}`: each run reads its own id, also when two runs of one flow execute at the same time. */
import { removeTempDirectory } from 'flow-core/testing';
import { StepRunner } from 'flow-engine';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { AssignableStep, ExecutionContext } from '../ipc/Protocol';
import { WorkerAdapter } from './WorkerAdapter';

const step = {
	id: 'who',
	name: 'Who',
	type: 'script',
	shell: 'bash',
	script: 'printf "%s %s" "${{ context.executionId }}" "$RUN_ID"',
	env: { RUN_ID: '${{ context.executionId }}' },
} as unknown as AssignableStep;

describe('WorkerAdapter context.executionId', () => {
	let dir: string;

	beforeAll(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-id-'));
	});

	afterAll(() => removeTempDirectory(dir));

	it('gives two concurrent runs of the same step their own id, in the script text and in env:', async () => {
		const results = await Promise.all(
			['run-a', 'run-b'].map(executionId => {
				const workspaceDir = path.join(dir, executionId);
				fs.mkdirSync(workspaceDir);
				const context: ExecutionContext = {
					executionId,
					inputs: {},
					stepOutputs: {},
					stepMeta: {},
					workspaceDir,
					outputsDir: path.join(`${workspaceDir}.meta`, 'outputs'),
					cwd: workspaceDir,
				};
				return new WorkerAdapter(() => new StepRunner({ interactive: false })).execute(step, context, () => undefined);
			})
		);

		expect(JSON.stringify(results[0])).toContain('run-a run-a');
		expect(JSON.stringify(results[1])).toContain('run-b run-b');
	});
});
