/**
 * An input declared with `default:` and not provided reaches the templates of a real script step.
 *
 * Real FlowExecutor + FlowOrchestrator + StepRunner + a real bash child; nothing is mocked.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { FlowDefinition, Workspace } from '../types';
import { FlowExecutor } from './FlowExecutor';

const TIMEOUT = 60_000;

let tmpDir: string;

beforeEach(() => {
	tmpDir = mkdtempSync(join(tmpdir(), 'flow-input-defaults-'));
});

afterEach(() => {
	rmSync(tmpDir, { recursive: true, force: true });
});

function workspace(): Workspace {
	return {
		id: 'defaults-ws',
		path: tmpDir,
		metaDir: tmpDir,
		mode: 'shared',
		concurrency: { key: 'defaults', activeTasks: new Set(), locked: false },
		createdAt: new Date().toISOString(),
		lastUsedAt: new Date().toISOString(),
		usageCount: 0,
	};
}

function probeFlow(): FlowDefinition {
	return {
		id: 'default-probe',
		version: '1.0.0',
		name: 'Default probe',
		description: 'a script reads an input that has a default',
		workspace: { mode: 'shared', gitStrategy: 'any', reusePolicy: 'always' },
		inputs: { tag: { type: 'text', required: false, default: 'flow-sandbox:m9' } },
		steps: [
			{
				id: 'probe',
				name: 'Probe',
				type: 'script',
				shell: 'bash',
				env: { PROBE_TAG: '${{ inputs.tag }}' },
				script: 'echo "PROBE=[$PROBE_TAG]"',
			},
		],
	} as FlowDefinition;
}

async function run(inputs: Record<string, unknown>): Promise<string> {
	const result = await new FlowExecutor().execute({
		taskId: 'task-defaults',
		flow: probeFlow(),
		workspace: workspace(),
		inputs,
	});
	expect(result.error).toBeUndefined();
	expect(result.success).toBe(true);
	return result.trace.steps[0].stdout ?? '';
}

describe('input defaults reach the templates of a run', () => {
	it(
		'renders the default when the input is not provided',
		async () => {
			expect(await run({})).toContain('PROBE=[flow-sandbox:m9]');
		},
		TIMEOUT
	);

	it(
		'renders the provided value over the default',
		async () => {
			expect(await run({ tag: 'from-cli' })).toContain('PROBE=[from-cli]');
		},
		TIMEOUT
	);
});
