/**
 * `${{ context.flowDir }}`: the directory of the flow file the run was loaded from, as a script step sees it
 * (script text and `env:` values), and the loud, actionable failure when the context does not carry it.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { OutputExtractor } from '../processing/OutputExtractor';
import type { TemplateContext } from '../processing/TemplateRenderer';
import { TemplateRenderer } from '../processing/TemplateRenderer';
import type { ScriptFlowStep, StepTrace } from '../types';
import { ScriptExecutor } from './ScriptExecutor';
import { executeScriptStep } from './ScriptStepExecutor';

let workspace: string;
let flowDir: string;

beforeAll(() => {
	workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'flowdir-workspace-'));
	flowDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowdir-config-'));
	fs.mkdirSync(path.join(flowDir, 'lib'));
	fs.writeFileSync(path.join(flowDir, 'lib', 'x.mjs'), "console.log('from-flow-dir');\n");
});

afterAll(() => {
	fs.rmSync(workspace, { recursive: true, force: true });
	fs.rmSync(flowDir, { recursive: true, force: true });
});

function posix(p: string): string {
	return p.replace(/\\/g, '/');
}

async function run(step: Record<string, unknown>, context: Record<string, string> | undefined): Promise<StepTrace> {
	const services = {
		templateRenderer: new TemplateRenderer(),
		scriptExecutor: new ScriptExecutor(),
		outputExtractor: { extract: () => ({}) } as unknown as OutputExtractor,
	};
	return executeScriptStep(
		{ id: 'call', name: 'Call', type: 'script', shell: 'bash', ...step } as unknown as ScriptFlowStep,
		workspace,
		{
			inputs: {},
			stepOutputs: new Map(),
			taskMetadata: {},
			...(context === undefined ? {} : { context }),
		} as TemplateContext,
		{ stepId: 'call' } as StepTrace,
		services
	);
}

describe('context.flowDir in a script step', () => {
	it('is rendered inside the script text: a host script next to the flow file runs from the workspace', async () => {
		const trace = await run(
			{ script: 'node "${{ context.flowDir }}/lib/x.mjs"' },
			{ flowDir: posix(flowDir), workspaceDir: workspace }
		);
		expect(trace.script).toBe(`node "${posix(flowDir)}/lib/x.mjs"`);
		expect(trace.exitCode).toBe(0);
		expect(trace.stdout).toContain('from-flow-dir');
	});

	it('is rendered in the step env: values', async () => {
		const trace = await run(
			{ script: 'printf "%s" "$FLOW_DIR"', env: { FLOW_DIR: '${{ context.flowDir }}' } },
			{ flowDir: posix(flowDir) }
		);
		expect(trace.env).toEqual({ FLOW_DIR: posix(flowDir) });
		expect(trace.stdout).toBe(posix(flowDir));
	});

	it('fails the step before anything runs, naming the variable and what to do, when the context has no flowDir', async () => {
		await expect(run({ script: 'echo "${{ context.flowDir }}"' }, { cwd: '/tmp' })).rejects.toThrow(
			/context\.flowDir is not set for this step.*flow cli update.*flow run <path-to-flow\.yml>/s
		);
	});

	it('fails in env: values too, and when there is no context at all', async () => {
		await expect(
			run({ script: 'echo hi', env: { FLOW_DIR: '${{ context.flowDir }}' } }, undefined)
		).rejects.toThrow(/context\.flowDir is not set for this step/);
	});

	it('does not fail a step that never mentions it', async () => {
		const trace = await run({ script: 'echo ok' }, undefined);
		expect(trace.exitCode).toBe(0);
	});
});
