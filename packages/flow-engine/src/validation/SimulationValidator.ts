/**
 * Simulation Validator
 *
 * Performs conceptual dry-run validation (no actual execution):
 * - Template rendering simulation
 * - Dependency chain analysis
 * - Execution path analysis
 * - Dead-end output detection
 * - Missing data detection
 *
 * This validator identifies issues that would cause runtime problems but aren't
 * caught by structural or semantic validation.
 */
import { TemplateEscape } from '../processing/TemplateEscape';
import { TEMPLATE_ROOTS, formatTemplateRoots } from '../processing/TemplateRenderer';
import type { FlowDefinition, FlowStep } from '../types';
import type { IssueCollector } from './ValidationTypes';
import { ValidationCode } from './ValidationTypes';

/**
 * Simulated step state for path analysis
 * @future This interface is reserved for future advanced path analysis features
 */
// interface SimulatedStepState {
// 	stepId: string;
// 	completed: boolean;
// 	outputs: Set<string>;
// 	conditionallyExecuted: boolean; // Step only runs on some paths
// }

/**
 * Execution path through the flow
 */
interface ExecutionPath {
	steps: string[];
	reachesTerminal: boolean;
	producedOutputs: Map<string, Set<string>>; // stepId -> output names
}

/**
 * Simulation Validator
 */
export class SimulationValidator {
	/**
	 * Create a new SimulationValidator
	 * @param issueCollector - Collector for validation issues
	 */
	constructor(private issueCollector: IssueCollector) {}

	/**
	 * Validate flow through simulation
	 * @param flow - Flow definition to validate
	 * @param stepIds - Set of valid step IDs
	 */
	public validateSimulation(flow: FlowDefinition, _stepIds: Set<string>): void {
		// Analyze dependency chains
		this.analyzeDependencyChains(flow);

		// Analyze execution paths
		this.analyzeExecutionPaths(flow);

		// Detect dead-end outputs
		this.detectDeadEndOutputs(flow);

		// Simulate template rendering
		this.simulateTemplateRendering(flow);
	}

	/**
	 * Analyze dependency chains to find data flow issues
	 */
	private analyzeDependencyChains(flow: FlowDefinition): void {
		// Build step map
		const stepMap = new Map<string, FlowStep>();
		for (const step of flow.steps) {
			stepMap.set(step.id, step);
		}

		// Trace each step's dependency chain
		for (const step of flow.steps) {
			if (step.depends && step.depends.length > 0) {
				this.traceDependencyChain(step, stepMap, new Set(), flow.id);
			}
		}
	}

	/**
	 * Trace dependency chain for a step
	 */
	private traceDependencyChain(
		step: FlowStep,
		stepMap: Map<string, FlowStep>,
		visited: Set<string>,
		flowId: string,
		depth: number = 0
	): void {
		// Warn on very deep dependency chains (>10 levels)
		if (depth > 10) {
			this.issueCollector.addIssue({
				severity: 'warning',
				code: ValidationCode.UNREACHABLE_STEP,
				message: `Step '${step.id}' has very deep dependency chain (${depth} levels)`,
				location: {
					stepId: step.id,
					field: 'depends',
					path: `${flowId}.steps[${step.id}].depends`,
				},
				suggestion: `Consider simplifying the dependency chain or breaking into subflows`,
				context: {
					actual: depth,
					expected: '< 10 levels',
				},
			});
			return;
		}

		// Check for circular dependencies (shouldn't happen if GraphValidator ran, but double-check)
		if (visited.has(step.id)) {
			return;
		}
		visited.add(step.id);

		// Trace dependencies recursively
		if (step.depends) {
			for (const depId of step.depends) {
				const depStep = stepMap.get(depId);
				if (depStep && depStep.depends) {
					this.traceDependencyChain(depStep, stepMap, visited, flowId, depth + 1);
				}
			}
		}
	}

	/**
	 * Analyze execution paths through the flow
	 */
	private analyzeExecutionPaths(flow: FlowDefinition): void {
		// Find root steps (no dependencies)
		const rootSteps = flow.steps.filter(step => !step.depends || step.depends.length === 0);

		if (rootSteps.length === 0) {
			// This should be caught by GraphValidator, but double-check
			this.issueCollector.addIssue({
				severity: 'error',
				code: ValidationCode.UNREACHABLE_STEP,
				message: `Flow has no root steps (all steps have dependencies)`,
				location: {
					path: `${flow.id}.steps`,
				},
				suggestion: `Ensure at least one step has no dependencies`,
			});
			return;
		}

		// Find terminal steps (no dependents and no conditionals)
		const dependents = this.buildDependentsMap(flow.steps);
		const terminalSteps = flow.steps.filter(step => {
			const deps = dependents.get(step.id) || new Set();
			return deps.size === 0 && !step.when;
		});

		if (terminalSteps.length === 0) {
			this.issueCollector.addIssue({
				severity: 'warning',
				code: ValidationCode.NO_TERMINAL_STEP,
				message: `Flow has no guaranteed terminal steps (all steps are conditional or have dependents)`,
				location: {
					path: `${flow.id}.steps`,
				},
				suggestion: `Ensure at least one execution path reaches a terminal step`,
			});
		}

		// Simulate execution paths
		const paths = this.simulateExecutionPaths(flow);

		// Check if all paths reach terminal steps
		const pathsWithoutTerminal = paths.filter(p => !p.reachesTerminal);
		if (pathsWithoutTerminal.length > 0) {
			this.issueCollector.addIssue({
				severity: 'warning',
				code: ValidationCode.NO_TERMINAL_STEP,
				message: `Some execution paths may not reach terminal steps`,
				location: {
					path: `${flow.id}.steps`,
				},
				suggestion: `Review conditional logic to ensure all paths complete`,
				context: {
					actual: `${pathsWithoutTerminal.length} incomplete paths`,
				},
			});
		}
	}

	/**
	 * Build map of dependents (reverse dependencies)
	 */
	private buildDependentsMap(steps: FlowStep[]): Map<string, Set<string>> {
		const dependents = new Map<string, Set<string>>();

		for (const step of steps) {
			if (step.depends) {
				for (const depId of step.depends) {
					if (!dependents.has(depId)) {
						dependents.set(depId, new Set());
					}
					dependents.get(depId)!.add(step.id);
				}
			}
		}

		return dependents;
	}

	/**
	 * Simulate execution paths through the flow
	 */
	private simulateExecutionPaths(flow: FlowDefinition): ExecutionPath[] {
		const paths: ExecutionPath[] = [];
		const stepMap = new Map<string, FlowStep>();

		for (const step of flow.steps) {
			stepMap.set(step.id, step);
		}

		// Find root steps
		const rootSteps = flow.steps.filter(step => !step.depends || step.depends.length === 0);

		// Simulate from each root (simplified - doesn't handle complex branching)
		for (const root of rootSteps) {
			const path: ExecutionPath = {
				steps: [root.id],
				reachesTerminal: !root.when, // Conditional roots may not execute
				producedOutputs: new Map(),
			};

			if (root.output) {
				path.producedOutputs.set(root.id, new Set(Object.keys(root.output)));
			}

			paths.push(path);
		}

		return paths;
	}

	/**
	 * Detect outputs that are produced but never used
	 */
	private detectDeadEndOutputs(flow: FlowDefinition): void {
		// Build map of all produced outputs
		const producedOutputs = new Map<string, Set<string>>();
		for (const step of flow.steps) {
			if (step.output) {
				producedOutputs.set(step.id, new Set(Object.keys(step.output)));
			}
		}

		// Build map of used outputs
		const usedOutputs = new Map<string, Set<string>>();

		for (const step of flow.steps) {
			// Check script/prompt/inputs for step output references
			const text = this.getStepText(step);

			// Extract step output references
			const stepRefPattern = /steps\.([a-zA-Z0-9_-]+)\.outputs\.([a-zA-Z0-9_-]+)/g;
			const matches = [...text.matchAll(stepRefPattern)];

			for (const match of matches) {
				const referencedStepId = match[1];
				const referencedOutput = match[2];

				if (!usedOutputs.has(referencedStepId)) {
					usedOutputs.set(referencedStepId, new Set());
				}
				usedOutputs.get(referencedStepId)!.add(referencedOutput);
			}
		}

		// Find unused outputs
		for (const [stepId, outputs] of producedOutputs) {
			const used = usedOutputs.get(stepId) || new Set();

			for (const outputName of outputs) {
				if (!used.has(outputName)) {
					this.issueCollector.addIssue({
						severity: 'info',
						code: ValidationCode.UNUSED_OUTPUT,
						message: `Output '${outputName}' from step '${stepId}' is never used`,
						location: {
							stepId: stepId,
							field: `output.${outputName}`,
							path: `${flow.id}.steps[${stepId}].output.${outputName}`,
						},
						suggestion: `Remove unused output or use it in a subsequent step`,
					});
				}
			}
		}
	}

	/**
	 * Get searchable text from a step
	 */
	private getStepText(step: FlowStep): string {
		let text = '';

		if (step.type === 'model') {
			text += step.prompt;
		} else if (step.type === 'script') {
			text += step.script;
		} else if (step.type === 'subflow') {
			text += JSON.stringify(step.inputs);
		}

		// 'when' is a JavaScript condition expression evaluated by ConditionEvaluator,
		// not a template interpolation -- do not validate its ${{ }} content with the whitelist.

		if (step.onFailure?.addComment) {
			text += step.onFailure.addComment;
		}

		// ${{ ... }} is an escaped literal for the renderer: not an expression to validate
		return TemplateEscape.strip(text);
	}

	/**
	 * Whitelist regex for valid template expressions.
	 * Valid forms:
	 *   inputs.<id>
	 *   steps.<id>.outputs.<id>
	 *   task.<id>  (prompt template only -- task is NOT available in when: conditions)
	 *   context.<id>
	 *   subStepFeedback  (bare root; '' without failed sub-steps, see TemplateRenderer)
	 * Where <id> is [a-zA-Z0-9_-]+ (inputs/task/context accept dotted paths, like TemplateRenderer.resolveNested)
	 */
	private static readonly VALID_TEMPLATE_EXPRESSION =
		/^(inputs\.[a-zA-Z0-9_.-]+|steps\.[a-zA-Z0-9_-]+\.outputs\.[a-zA-Z0-9_.-]+|steps\.[a-zA-Z0-9_-]+\.meta\.[a-zA-Z0-9_.-]+|subSteps\.[a-zA-Z0-9_-]+\.outputs\.[a-zA-Z0-9_.-]+|subSteps\.[a-zA-Z0-9_-]+\.status\.[a-zA-Z0-9_-]+|task\.[a-zA-Z0-9_.-]+|context\.[a-zA-Z0-9_.-]+|subStepFeedback)$/;

	/**
	 * Validate a single template expression against the whitelist.
	 * Adds an INVALID_TEMPLATE_SYNTAX error if it does not match.
	 * Adds an UNDECLARED_OUTPUT_KEY error if the referenced output key is not declared
	 * on the source step (only when the source step has an explicit `output:` config).
	 */
	private validateTemplateExpression(expression: string, step: FlowStep, flow: FlowDefinition): void {
		if (!SimulationValidator.VALID_TEMPLATE_EXPRESSION.test(expression)) {
			// A well-formed identifier root the renderer does not know (e.g. `flow`): name it and list the valid roots
			const rootMatch = /^([a-zA-Z_][a-zA-Z0-9_-]*)(?:\.|$)/.exec(expression);
			const unknownRoot =
				rootMatch && !(TEMPLATE_ROOTS as readonly string[]).includes(rootMatch[1]!) ? rootMatch[1] : undefined;
			this.issueCollector.addIssue({
				severity: 'error',
				code: ValidationCode.INVALID_TEMPLATE_SYNTAX,
				message: unknownRoot
					? `Invalid template expression: \${{ ${expression} }} -- Unknown root '${unknownRoot}'. Use ${formatTemplateRoots()}`
					: `Invalid template expression: \${{ ${expression} }}`,
				location: {
					stepId: step.id,
					field: step.type === 'model' ? 'prompt' : 'script',
					path: `${flow.id}.steps[${step.id}]`,
				},
				suggestion:
					'Valid forms: ${{ inputs.name }}, ${{ steps.step-id.outputs.varName }}, ${{ subSteps.step-id.outputs.stderr }}, ${{ subSteps.step-id.status.failed }}, ${{ context.cwd }}, ${{ context.executionId }}, ${{ context.flowDir }}, ${{ subStepFeedback }}.' +
					' To write a literal (not evaluated), prefix with an extra dollar sign: double-dollar then braces.',
				context: {
					actual: expression,
					expected:
						'inputs.<id> | steps.<id>.outputs.<id> | subSteps.<id>.outputs.<id> | subSteps.<id>.status.<field> | context.<id> | subStepFeedback',
				},
			});
			return;
		}

		// subStepFeedback renders as '' unless the step is the parent of sub-steps (declared via `parent:`).
		// The renderer does not fail, so mirror it with a warning that names the cause.
		if (expression === 'subStepFeedback' && !flow.steps.some(s => s.parent === step.id)) {
			this.issueCollector.addIssue({
				severity: 'warning',
				code: ValidationCode.UNDEFINED_VARIABLE,
				message: `\${{ subStepFeedback }} in step '${step.id}' will always be empty: no step declares parent '${step.id}'`,
				location: {
					stepId: step.id,
					field: step.type === 'model' ? 'prompt' : 'script',
					path: `${flow.id}.steps[${step.id}]`,
				},
				suggestion: `Add sub-steps with 'parent: ${step.id}' or remove the reference`,
				context: { actual: expression, expected: 'a step that is the parent of at least one other step' },
			});
		}

		// Check undeclared output key: steps.<sourceId>.outputs.<key>
		const stepsRef = /^steps\.([a-zA-Z0-9_-]+)\.outputs\.([a-zA-Z0-9_-]+)$/.exec(expression);
		if (stepsRef) {
			const sourceStepId = stepsRef[1]!;
			const outputKey = stepsRef[2]!;
			const sourceStep = flow.steps.find(s => s.id === sourceStepId);
			// rawOutput, stdout, stderr are always available regardless of output: config
			const implicitKeys = new Set(['rawOutput', 'response', 'stdout', 'stderr', 'exitCode', 'success']);
			if (sourceStep?.output && Object.keys(sourceStep.output).length > 0 && !implicitKeys.has(outputKey)) {
				if (!(outputKey in sourceStep.output)) {
					this.issueCollector.addIssue({
						severity: 'error',
						code: ValidationCode.UNDECLARED_OUTPUT_KEY,
						message: `Step '${sourceStepId}' has no declared output '${outputKey}' (declared: ${Object.keys(sourceStep.output).join(', ')})`,
						location: {
							stepId: step.id,
							field: step.type === 'model' ? 'prompt' : 'script',
							path: `${flow.id}.steps[${step.id}]`,
						},
						suggestion: `Use one of the declared outputs: ${Object.keys(sourceStep.output).join(', ')}`,
						context: {
							actual: outputKey,
							expected: Object.keys(sourceStep.output).join(' | '),
						},
					});
				}
			}
		}
	}

	/**
	 * Simulate template rendering to find issues
	 */
	private simulateTemplateRendering(flow: FlowDefinition): void {
		// Check for template expressions that won't work
		for (const step of flow.steps) {
			const text = this.getStepText(step);

			// Extract all template expressions and validate each against the whitelist
			const templateRegex = /\$\{\{\s*([^}]+?)\s*\}\}/g;
			let match;
			while ((match = templateRegex.exec(text)) !== null) {
				const expression = match[1].trim();
				this.validateTemplateExpression(expression, step, flow);
			}
		}
	}
}
