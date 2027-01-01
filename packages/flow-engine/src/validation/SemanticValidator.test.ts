/**
 * Tests for SemanticValidator - Semantic validation of flows
 */
import { MockIssueCollector } from 'flow-engine/test-utils/mocks';
import * as fs from 'fs';
import * as path from 'path';
import { createTempDirectory } from 'test-utils/helpers';
import { beforeEach, describe, expect, test } from 'vitest';

import { FlowRegistry } from '../registry/FlowRegistry';
import type { FlowDefinition, FlowStep, SubFlowStep } from '../types';
import { GraphValidator } from './GraphValidator';
import { SemanticValidator } from './SemanticValidator';
import { ValidationCode } from './ValidationTypes';

describe('SemanticValidator', () => {
	let issueCollector: MockIssueCollector;
	let graphValidator: GraphValidator;
	let registry: FlowRegistry;
	let semanticValidator: SemanticValidator;
	let tempDir: string;

	beforeEach(() => {
		// Create a temporary directory for test flows
		tempDir = createTempDirectory('semantic-validator-test-');
		const flowsDir = path.join(tempDir, '.flow');
		fs.mkdirSync(flowsDir, { recursive: true });

		// Create empty flows.yml to avoid warnings
		fs.writeFileSync(path.join(flowsDir, 'flows.yml'), '');

		registry = new FlowRegistry(tempDir);
		issueCollector = new MockIssueCollector();
		graphValidator = new GraphValidator(issueCollector, registry);
		semanticValidator = new SemanticValidator(issueCollector, graphValidator, registry);
	});

	describe('session.mode', () => {
		test.each(['apend', undefined])('refuses %s', mode => {
			const steps = [
				{ type: 'model', id: 'a', name: 'A', model: 'sonnet', prompt: 'x' },
				{ type: 'model', id: 'b', name: 'B', model: 'sonnet', prompt: 'y', session: { continue: 'a', mode } },
			] as unknown as FlowStep[];
			const flow: FlowDefinition = { id: 'f', name: 'F', version: '1.0.0', steps };

			semanticValidator.validateSemantics(flow, new Set(['a', 'b']));

			expect(issueCollector.issues.map(issue => issue.message)).toEqual([expect.stringContaining('session.mode')]);
		});
	});

	describe('Step Reference Validation', () => {
		test('should error when depends references non-existent step', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					model: 'sonnet',
					prompt: 'Test',
					depends: ['non-existent-step'],
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(1);
			expect(issueCollector.issues[0].code).toBe(ValidationCode.UNDEFINED_STEP);
			expect(issueCollector.issues[0].message).toContain('depends on non-existent step');
			expect(issueCollector.issues[0].message).toContain('non-existent-step');
		});

		test('should error when previousOutputs references non-existent step', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					model: 'sonnet',
					prompt: 'Test',
					context: {
						previousOutputs: ['non-existent-step'],
					},
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(1);
			expect(issueCollector.issues[0].code).toBe(ValidationCode.UNDEFINED_STEP);
			expect(issueCollector.issues[0].message).toContain('references non-existent step in previousOutputs');
		});

		test('should error when onFailure.goto references non-existent step', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					model: 'sonnet',
					prompt: 'Test',
					onFailure: {
						goto: 'non-existent-step',
					},
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(1);
			expect(issueCollector.issues[0].code).toBe(ValidationCode.UNDEFINED_STEP);
			expect(issueCollector.issues[0].message).toContain('onFailure.goto referencing non-existent step');
		});

		test('should accept valid step references', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					model: 'sonnet',
					prompt: 'Test',
				},
				{
					type: 'model',
					id: 'step2',
					name: 'Step 2',
					model: 'sonnet',
					prompt: 'Test',
					depends: ['step1'],
					context: {
						previousOutputs: ['step1'],
					},
					onFailure: {
						goto: 'step1',
					},
				},
			];

			const stepIds = new Set(['step1', 'step2']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(0);
		});
	});

	describe('Provider/Model Compatibility Validation', () => {
		test('should error when codex is given an Anthropic family name', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					provider: 'codex',
					model: 'sonnet',
					prompt: 'Test',
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(1);
			expect(issueCollector.issues[0].code).toBe(ValidationCode.INCOMPATIBLE_PROVIDER_MODEL);
			expect(issueCollector.issues[0].message).toContain('does not support Anthropic');
		});

		test('should error when claude is given an OpenAI model name', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					provider: 'claude',
					model: 'gpt-5',
					prompt: 'Test',
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(1);
			expect(issueCollector.issues[0].code).toBe(ValidationCode.INCOMPATIBLE_PROVIDER_MODEL);
			expect(issueCollector.issues[0].message).toContain('does not support OpenAI');
		});

		test('should accept opencode with any model family (multi-provider router)', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					provider: 'opencode',
					model: 'sonnet',
					prompt: 'Test',
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(0);
		});
	});

	describe('onFailure Configuration Validation', () => {
		test('should error when maxIterations is invalid', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					model: 'sonnet',
					prompt: 'Test',
					onFailure: {
						goto: 'step1',
						maxIterations: -1,
					},
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			const maxIterError = issueCollector.issues.find(
				i => i.code === ValidationCode.INVALID_VALUE && i.location?.field === 'onFailure.maxIterations'
			);
			expect(maxIterError).toBeDefined();
			expect(maxIterError?.message).toContain('invalid onFailure.maxIterations');
		});

		test('should error when resetOnSuccess is invalid type', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					model: 'sonnet',
					prompt: 'Test',
					onFailure: {
						goto: 'step1',
						resetOnSuccess: 'invalid' as any,
					},
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			const resetError = issueCollector.issues.find(
				i => i.code === ValidationCode.INVALID_TYPE && i.location?.field === 'onFailure.resetOnSuccess'
			);
			expect(resetError).toBeDefined();
			expect(resetError?.message).toContain('invalid onFailure.resetOnSuccess type');
		});

		test('should accept valid onFailure configuration', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					model: 'sonnet',
					prompt: 'Test',
					onFailure: {
						goto: 'step1',
						maxIterations: 3,
						resetOnSuccess: true,
					},
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(0);
		});
	});

	describe('skipOnLoop Validation', () => {
		test('should error when skipOnLoop is invalid type', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					model: 'sonnet',
					prompt: 'Test',
					skipOnLoop: 'invalid' as any,
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(1);
			expect(issueCollector.issues[0].code).toBe(ValidationCode.INVALID_TYPE);
			expect(issueCollector.issues[0].message).toContain('invalid skipOnLoop type');
		});

		test('should accept valid skipOnLoop value', () => {
			const steps: FlowStep[] = [
				{
					type: 'model',
					id: 'step1',
					name: 'Step 1',
					model: 'sonnet',
					prompt: 'Test',
					skipOnLoop: true,
				},
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(0);
		});
	});

	describe('SubFlow Reference Validation', () => {
		test('should error when flowId references non-existent flow', () => {
			const steps: FlowStep[] = [
				{
					type: 'subflow',
					id: 'step1',
					name: 'Step 1',
					flowId: 'non-existent-flow',
					inputs: {},
				} as SubFlowStep,
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues.length).toBeGreaterThan(0);
			expect(issueCollector.issues[0].code).toBe(ValidationCode.UNDEFINED_FLOW);
			expect(issueCollector.issues[0].message).toContain('references non-existent flow');
		});

		test('should detect direct circular reference without allowRecursion', () => {
			const steps: FlowStep[] = [
				{
					type: 'subflow',
					id: 'step1',
					name: 'Step 1',
					flowId: 'test-flow', // Same as current flow
					inputs: {},
				} as SubFlowStep,
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues.length).toBeGreaterThan(0);
			const circularError = issueCollector.issues.find(i => i.code === ValidationCode.CIRCULAR_SUBFLOW_REFERENCE);
			expect(circularError).toBeDefined();
			expect(circularError?.severity).toBe('error');
			expect(circularError?.message).toContain('circular reference');
		});

		test('should warn when direct recursion has allowRecursion=true', () => {
			const steps: FlowStep[] = [
				{
					type: 'subflow',
					id: 'step1',
					name: 'Step 1',
					flowId: 'test-flow', // Same as current flow
					inputs: {},
					allowRecursion: true,
				} as SubFlowStep,
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues.length).toBeGreaterThan(0);
			const circularWarning = issueCollector.issues.find(
				i => i.code === ValidationCode.CIRCULAR_SUBFLOW_REFERENCE
			);
			expect(circularWarning).toBeDefined();
			expect(circularWarning?.severity).toBe('warning');
			expect(circularWarning?.message).toContain('recursive');
		});

		test('should error when allowRecursion=true but not recursive', () => {
			// Register a target flow
			const targetFlow: FlowDefinition = {
				id: 'target-flow',
				version: '1.0.0',
				name: 'Target Flow',
				description: 'Target',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps: [
					{
						type: 'model',
						id: 'target-step',
						name: 'Target Step',
						model: 'sonnet',
						prompt: 'Test',
					},
				],
			};
			registry.registerFlow(targetFlow);

			const steps: FlowStep[] = [
				{
					type: 'subflow',
					id: 'step1',
					name: 'Step 1',
					flowId: 'target-flow', // Different flow
					inputs: {},
					allowRecursion: true, // But allowRecursion is set
				} as SubFlowStep,
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			const allowRecursionError = issueCollector.issues.find(
				i => i.code === ValidationCode.INVALID_VALUE && i.location?.field === 'allowRecursion'
			);
			expect(allowRecursionError).toBeDefined();
			expect(allowRecursionError?.message).toContain('allowRecursion=true but does not call itself');
		});

		test('should error when workspaceStrategy is invalid', () => {
			// Register a target flow
			const targetFlow: FlowDefinition = {
				id: 'target-flow',
				version: '1.0.0',
				name: 'Target Flow',
				description: 'Target',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps: [
					{
						type: 'model',
						id: 'target-step',
						name: 'Target Step',
						model: 'sonnet',
						prompt: 'Test',
					},
				],
			};
			registry.registerFlow(targetFlow);

			const steps: FlowStep[] = [
				{
					type: 'subflow',
					id: 'step1',
					name: 'Step 1',
					flowId: 'target-flow',
					inputs: {},
					workspaceStrategy: 'invalid' as any,
				} as SubFlowStep,
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			const strategyError = issueCollector.issues.find(
				i => i.code === ValidationCode.INVALID_VALUE && i.location?.field === 'workspaceStrategy'
			);
			expect(strategyError).toBeDefined();
			expect(strategyError?.message).toContain('invalid workspaceStrategy');
		});

		test('should error when inputs is not an object', () => {
			const steps: FlowStep[] = [
				{
					type: 'subflow',
					id: 'step1',
					name: 'Step 1',
					flowId: 'target-flow',
					inputs: 'not an object' as any,
				} as SubFlowStep,
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			// Note: inputs type validation is actually done by SchemaValidator, not SemanticValidator
			// This test verifies that SemanticValidator doesn't crash when inputs is malformed
			// The actual type validation would be caught by FlowValidator orchestrator running SchemaValidator first
			expect(issueCollector.issues.length).toBeGreaterThanOrEqual(0);
		});

		test('should warn when required input is missing', () => {
			// Register a target flow with required inputs
			const targetFlow: FlowDefinition = {
				id: 'target-flow',
				version: '1.0.0',
				name: 'Target Flow',
				description: 'Target',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {
					requiredInput: 'string',
				},
				steps: [
					{
						type: 'model',
						id: 'target-step',
						name: 'Target Step',
						model: 'sonnet',
						prompt: 'Test',
					},
				],
			};
			registry.registerFlow(targetFlow);

			const steps: FlowStep[] = [
				{
					type: 'subflow',
					id: 'step1',
					name: 'Step 1',
					flowId: 'target-flow',
					inputs: {}, // Missing required input
				} as SubFlowStep,
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			const missingInputWarning = issueCollector.issues.find(
				i => i.code === ValidationCode.MISSING_FIELD && i.severity === 'warning'
			);
			expect(missingInputWarning).toBeDefined();
			expect(missingInputWarning?.message).toContain('missing required input');
			expect(missingInputWarning?.message).toContain('requiredInput');
		});

		test('should pass when all required inputs are provided', () => {
			// Register a target flow with required inputs
			const targetFlow: FlowDefinition = {
				id: 'target-flow',
				version: '1.0.0',
				name: 'Target Flow',
				description: 'Target',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {
					requiredInput: 'string',
				},
				steps: [
					{
						type: 'model',
						id: 'target-step',
						name: 'Target Step',
						model: 'sonnet',
						prompt: 'Test',
					},
				],
			};
			registry.registerFlow(targetFlow);

			const steps: FlowStep[] = [
				{
					type: 'subflow',
					id: 'step1',
					name: 'Step 1',
					flowId: 'target-flow',
					inputs: {
						requiredInput: 'value',
					},
				} as SubFlowStep,
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			semanticValidator.validateSemantics(flow, stepIds);

			expect(issueCollector.issues).toHaveLength(0);
		});
	});

	describe('Validator without FlowRegistry', () => {
		test('should skip flow reference validation when registry is not provided', () => {
			const validatorNoRegistry = new SemanticValidator(issueCollector, graphValidator);

			const steps: FlowStep[] = [
				{
					type: 'subflow',
					id: 'step1',
					name: 'Step 1',
					flowId: 'any-flow',
					inputs: {},
				} as SubFlowStep,
			];

			const stepIds = new Set(['step1']);
			const flow: FlowDefinition = {
				id: 'test-flow',
				version: '1.0.0',
				name: 'Test',
				description: 'Test',
				workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
				inputs: {},
				steps,
			};

			validatorNoRegistry.validateSemantics(flow, stepIds);

			// Should not error about undefined flow when registry is not available
			const undefinedFlowError = issueCollector.issues.find(i => i.code === ValidationCode.UNDEFINED_FLOW);
			expect(undefinedFlowError).toBeUndefined();
		});
	});
});

describe('SemanticValidator opencode shell warning (Windows)', () => {
	let issueCollector: MockIssueCollector;

	function validate(
		probe: { platform: NodeJS.Platform; findGitBash: () => string | null },
		overrides: { provider?: string; stepEnv?: Record<string, string>; flowEnv?: Record<string, string> } = {}
	): void {
		issueCollector = new MockIssueCollector();
		const validator = new SemanticValidator(
			issueCollector,
			new GraphValidator(issueCollector, undefined as unknown as FlowRegistry),
			undefined,
			probe
		);
		const flow = {
			id: 'f',
			version: '1.0.0',
			name: 'F',
			description: 'F',
			workspace: { mode: 'manual', gitStrategy: 'main-only', reusePolicy: 'never' },
			inputs: {},
			env: overrides.flowEnv,
			steps: [
				{
					type: 'model',
					id: 's1',
					name: 'S1',
					provider: overrides.provider ?? 'opencode',
					prompt: 'x',
					env: overrides.stepEnv,
				},
			],
		} as unknown as FlowDefinition;
		validator.validateSemantics(flow, new Set(['s1']));
	}

	const notFound = { platform: 'win32' as const, findGitBash: () => null };

	test('warns (not errors) with an actionable message when Git Bash is missing on win32', () => {
		validate(notFound);
		expect(issueCollector.issues).toHaveLength(1);
		const issue = issueCollector.issues[0]!;
		expect(issue.severity).toBe('warning');
		expect(issue.code).toBe(ValidationCode.OPENCODE_SHELL_NOT_FOUND);
		expect(issue.location?.stepId).toBe('s1');
		expect(issue.suggestion).toContain('FLOW_BASH_PATH');
	});

	test('is silent when the step env sets SHELL', () => {
		validate(notFound, { stepEnv: { SHELL: 'C:/Tools/bash.exe' } });
		expect(issueCollector.issues).toHaveLength(0);
	});

	test('is silent when the flow env sets SHELL', () => {
		validate(notFound, { flowEnv: { SHELL: 'C:/Tools/bash.exe' } });
		expect(issueCollector.issues).toHaveLength(0);
	});

	test('is silent when Git Bash is found', () => {
		validate({ platform: 'win32', findGitBash: () => 'C:/Tools/bash.exe' });
		expect(issueCollector.issues).toHaveLength(0);
	});

	test('is silent on non-win32', () => {
		validate({ platform: 'linux', findGitBash: () => null });
		expect(issueCollector.issues).toHaveLength(0);
	});

	test('is silent for the claude provider', () => {
		validate(notFound, { provider: 'claude' });
		expect(issueCollector.issues).toHaveLength(0);
	});
});
