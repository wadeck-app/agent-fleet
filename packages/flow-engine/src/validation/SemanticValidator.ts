/**
 * Semantic Validator
 *
 * Validates semantic correctness of flow definitions:
 * - Step dependency references (depends field)
 * - previousOutputs references in step context
 * - onFailure.goto references and configuration
 * - skipOnLoop flags
 * - Subflow references and input mappings
 * - Subflow workspaceStrategy validation
 * - allowRecursion flag usage
 *
 * This validator assumes the flow has already passed schema validation,
 * so basic structure (step IDs, types) is guaranteed to be valid.
 */
import { checkProviderModelCompatibility } from '../processing/ModelAliases';
import {
	OPENCODE_SHELL_NOT_FOUND_ADVICE,
	type OpenCodeShellProbe,
	defaultOpenCodeShellProbe,
	resolveOpenCodeShell,
} from '../processing/OpenCodeWindowsShell';
import type { FlowRegistry } from '../registry/FlowRegistry';
import type { FlowDefinition, FlowStep, ModelFlowStep, SubFlowStep, WorkspaceStrategy } from '../types';
import type { GraphValidator } from './GraphValidator';
import type { IssueCollector } from './ValidationTypes';
import { ValidationCode } from './ValidationTypes';

// Values accepted by a model step's session.mode
const SESSION_MODES: readonly string[] = ['append', 'fork', 'compact'];

/**
 * Semantic Validator - validates semantic correctness of flows
 */
export class SemanticValidator {
	/**
	 * Create a new SemanticValidator
	 * @param issueCollector - Collector for validation issues
	 * @param graphValidator - Graph validator for circular subflow checks
	 * @param flowRegistry - Optional registry for subflow validation
	 */
	constructor(
		private issueCollector: IssueCollector,
		private graphValidator: GraphValidator,
		private flowRegistry?: FlowRegistry,
		private shellProbe: OpenCodeShellProbe = defaultOpenCodeShellProbe
	) {}

	/**
	 * Validate semantic correctness of a flow
	 * This is the main entry point for semantic validation
	 *
	 * @param flow - Flow definition to validate
	 * @param stepIds - Set of valid step IDs (from schema validation)
	 */
	public validateSemantics(flow: FlowDefinition, stepIds: Set<string>): void {
		// Validate step references (next, conditions, previousOutputs)
		this.validateStepReferences(flow.steps, stepIds);

		this.validateOpenCodeShell(flow);

		// Validate subflow references and configuration
		for (const step of flow.steps) {
			if (step.type === 'subflow') {
				this.validateSubFlowReferences(step as SubFlowStep, flow.id);
			}
		}
	}

	/**
	 * Warn (never fail) when an opencode model step would run its bash tool under PowerShell:
	 * Windows, no SHELL in the flow/step env, and Git Bash cannot be found.
	 */
	private validateOpenCodeShell(flow: FlowDefinition): void {
		for (const step of flow.steps) {
			if (step.type !== 'model') {
				continue;
			}
			const modelStep = step as ModelFlowStep;
			if (modelStep.provider !== 'opencode') {
				continue;
			}
			const decision = resolveOpenCodeShell({ ...(flow.env ?? {}), ...(modelStep.env ?? {}) }, this.shellProbe);
			if (decision.kind !== 'not-found') {
				continue;
			}
			this.issueCollector.addIssue({
				severity: 'warning',
				code: ValidationCode.OPENCODE_SHELL_NOT_FOUND,
				message: `Step '${step.id}': ${OPENCODE_SHELL_NOT_FOUND_ADVICE}`,
				location: { stepId: step.id, field: 'env' },
				suggestion:
					'Install Git for Windows, or set FLOW_BASH_PATH / env.SHELL to the full path of a bash.exe.',
			});
		}
	}

	/**
	 * Validate step references (depends, previousOutputs, onFailure.goto)
	 *
	 * @param steps - Flow steps to validate
	 * @param stepIds - Set of valid step IDs
	 */
	private validateStepReferences(steps: FlowStep[], stepIds: Set<string>): void {
		for (const step of steps) {
			// Validate parent+depends redundancy: parent already implies dependency
			if (step.parent && step.depends) {
				const parentId = step.parent;
				if (step.depends.includes(parentId)) {
					this.issueCollector.addIssue({
						severity: 'error',
						code: ValidationCode.INVALID_VALUE,
						message: `Step '${step.id}' declares both parent='${parentId}' and depends=['${parentId}', ...] - parent already implies dependency; remove '${parentId}' from depends`,
						location: { stepId: step.id, field: 'depends' },
						suggestion: `Remove '${parentId}' from the depends array; parent='${parentId}' already establishes the dependency`,
					});
				}
			}

			// Validate depends
			if (step.depends) {
				for (let i = 0; i < step.depends.length; i++) {
					const depId = step.depends[i];
					if (!stepIds.has(depId)) {
						this.issueCollector.addIssue({
							severity: 'error',
							code: ValidationCode.UNDEFINED_STEP,
							message: `Step '${step.id}' depends on non-existent step: ${depId}`,
							location: { stepId: step.id, field: `depends[${i}]` },
							suggestion: `Choose an existing step: ${Array.from(stepIds).join(', ')}`,
							context: {
								actual: depId,
								related: Array.from(stepIds),
							},
						});
					}
				}
			}

			// Validate previousOutputs
			if (step.context?.previousOutputs) {
				for (const refStepId of step.context.previousOutputs) {
					if (!stepIds.has(refStepId)) {
						this.issueCollector.addIssue({
							severity: 'error',
							code: ValidationCode.UNDEFINED_STEP,
							message: `Step '${step.id}' references non-existent step in previousOutputs: ${refStepId}`,
							location: { stepId: step.id, field: 'context.previousOutputs' },
							suggestion: `Choose an existing step: ${Array.from(stepIds).join(', ')}`,
							context: {
								actual: refStepId,
								related: Array.from(stepIds),
							},
						});
					}
				}
			}

			// Validate onFailure.goto (feedback loops)
			if (step.onFailure?.goto) {
				const targetStepId = step.onFailure.goto;
				if (!stepIds.has(targetStepId)) {
					this.issueCollector.addIssue({
						severity: 'error',
						code: ValidationCode.UNDEFINED_STEP,
						message: `Step '${step.id}' has onFailure.goto referencing non-existent step: ${targetStepId}`,
						location: { stepId: step.id, field: 'onFailure.goto' },
						suggestion: `Choose an existing step: ${Array.from(stepIds).join(', ')}`,
						context: {
							actual: targetStepId,
							related: Array.from(stepIds),
						},
					});
				}

				// Validate maxIterations (optional, but should be positive if present)
				if (step.onFailure.maxIterations !== undefined) {
					const maxIter = step.onFailure.maxIterations;
					if (typeof maxIter !== 'number' || maxIter < 1) {
						this.issueCollector.addIssue({
							severity: 'error',
							code: ValidationCode.INVALID_VALUE,
							message: `Step '${step.id}' has invalid onFailure.maxIterations: ${maxIter}`,
							location: { stepId: step.id, field: 'onFailure.maxIterations' },
							suggestion: 'maxIterations must be a positive integer (default: 3)',
							context: {
								actual: maxIter,
								expected: 'positive integer',
							},
						});
					}
				}

				// Validate resetOnSuccess (optional, but should be boolean if present)
				if (step.onFailure.resetOnSuccess !== undefined) {
					if (typeof step.onFailure.resetOnSuccess !== 'boolean') {
						this.issueCollector.addIssue({
							severity: 'error',
							code: ValidationCode.INVALID_TYPE,
							message: `Step '${step.id}' has invalid onFailure.resetOnSuccess type`,
							location: { stepId: step.id, field: 'onFailure.resetOnSuccess' },
							suggestion: 'resetOnSuccess must be a boolean (true or false)',
							context: {
								actual: typeof step.onFailure.resetOnSuccess,
								expected: 'boolean',
							},
						});
					}
				}
			}

			// Validate skipOnLoop (optional, but should be boolean if present)
			if (step.skipOnLoop !== undefined && typeof step.skipOnLoop !== 'boolean') {
				this.issueCollector.addIssue({
					severity: 'error',
					code: ValidationCode.INVALID_TYPE,
					message: `Step '${step.id}' has invalid skipOnLoop type`,
					location: { stepId: step.id, field: 'skipOnLoop' },
					suggestion: 'skipOnLoop must be a boolean (true or false)',
					context: {
						actual: typeof step.skipOnLoop,
						expected: 'boolean',
					},
				});
			}

			// Validate provider/model-family compatibility (model steps only)
			if (step.type === 'model') {
				const modelStep = step as ModelFlowStep;
				const provider = modelStep.provider ?? 'claude';
				const incompatibility = checkProviderModelCompatibility(provider, modelStep.model);
				if (incompatibility) {
					this.issueCollector.addIssue({
						severity: 'error',
						code: ValidationCode.INCOMPATIBLE_PROVIDER_MODEL,
						message: `Step '${step.id}': ${incompatibility}`,
						location: { stepId: step.id, field: 'model' },
						suggestion: 'Use a model family that provider supports, or change the provider.',
						context: { actual: modelStep.model, related: [provider] },
					});
				}
			}

			// A mistyped mode would otherwise start a new session
			const mode: unknown = step.type === 'model' ? (step as import('../types').ModelFlowStep).session?.mode : undefined;
			if (step.type === 'model' && (step as import('../types').ModelFlowStep).session && !SESSION_MODES.includes(mode as string)) {
				this.issueCollector.addIssue({
					severity: 'error',
					code: ValidationCode.INVALID_VALUE,
					message: `Step '${step.id}' has an invalid session.mode: ${JSON.stringify(mode)}`,
					location: { stepId: step.id, field: 'session.mode' },
					suggestion: `Use one of: ${SESSION_MODES.join(', ')}`,
					context: { actual: String(mode), expected: SESSION_MODES.join(' | ') },
				});
			}

			// Validate session.continue (model steps only)
			if (step.type === 'model' && (step as import('../types').ModelFlowStep).session?.continue) {
				const contId = (step as import('../types').ModelFlowStep).session!.continue;
				if (!stepIds.has(contId)) {
					this.issueCollector.addIssue({
						severity: 'error',
						code: ValidationCode.UNDEFINED_STEP,
						message: `Step '${step.id}' has session.continue referencing non-existent step: ${contId}`,
						location: { stepId: step.id, field: 'session.continue' },
						suggestion: `Choose an existing step: ${Array.from(stepIds).join(', ')}`,
						context: { actual: contId, related: Array.from(stepIds) },
					});
				} else {
					const contStep = steps.find(s => s.id === contId);
					if (contStep && contStep.type !== 'model') {
						this.issueCollector.addIssue({
							severity: 'error',
							code: ValidationCode.INVALID_VALUE,
							message: `Step '${step.id}' has session.continue pointing to '${contId}' which is not a model step`,
							location: { stepId: step.id, field: 'session.continue' },
							suggestion: 'session.continue must reference a model step',
							context: { actual: contStep.type, expected: 'model' },
						});
					}
				}
			}
		}
	}

	/**
	 * Validate subflow references and configuration
	 *
	 * This validates:
	 * - Circular subflow dependencies (via GraphValidator)
	 * - Flow existence in registry
	 * - Input mappings match target flow inputs
	 * - workspaceStrategy is valid
	 * - allowRecursion flag is used correctly
	 *
	 * @param step - SubFlow step to validate
	 * @param currentFlowId - ID of the flow containing this step
	 */
	private validateSubFlowReferences(step: SubFlowStep, currentFlowId: string): void {
		// Check for circular references FIRST (before checking if flow exists)
		// This is important because a flow might reference itself before it's registered
		const isCircular = this.graphValidator.validateSubFlowCircularity(step, currentFlowId);
		if (isCircular) {
			return; // No point checking further for circular flows
		}

		// Now validate flowId references an existing flow (if registry is available)
		// Skip this check for self-references (already handled by GraphValidator)
		if (this.flowRegistry && step.flowId !== currentFlowId) {
			if (!this.flowRegistry.hasFlow(step.flowId)) {
				const availableFlows = this.flowRegistry.getFlowIds();
				this.issueCollector.addIssue({
					severity: 'error',
					code: ValidationCode.UNDEFINED_FLOW,
					message: `SubFlow step '${step.id}' references non-existent flow '${step.flowId}'`,
					location: { stepId: step.id, field: 'flowId' },
					suggestion:
						availableFlows.length > 0
							? `Available flows: ${availableFlows.join(', ')}`
							: 'No flows are currently registered',
					context: {
						actual: step.flowId,
						related: availableFlows,
					},
				});
				return; // Can't validate inputs without the flow
			}

			// Validate required inputs are provided
			const referencedFlow = this.flowRegistry.getFlow(step.flowId);
			if (referencedFlow && referencedFlow.inputs) {
				const providedInputs = Object.keys(step.inputs || {});
				const requiredInputs = Object.keys(referencedFlow.inputs);

				for (const inputKey of requiredInputs) {
					if (!providedInputs.includes(inputKey)) {
						this.issueCollector.addIssue({
							severity: 'warning',
							code: ValidationCode.MISSING_FIELD,
							message: `SubFlow step '${step.id}' missing required input '${inputKey}' for flow '${step.flowId}'`,
							location: { stepId: step.id, field: 'inputs' },
							suggestion: `Add input mapping: inputs.${inputKey}`,
							context: {
								expected: requiredInputs,
								actual: providedInputs,
							},
						});
					}
				}
			}
		}

		// Validate workspaceStrategy (optional, but should be valid if present)
		if (step.workspaceStrategy !== undefined) {
			const validStrategies: WorkspaceStrategy[] = ['inherit', 'separate'];
			if (!validStrategies.includes(step.workspaceStrategy)) {
				this.issueCollector.addIssue({
					severity: 'error',
					code: ValidationCode.INVALID_VALUE,
					message: `SubFlow step '${step.id}' has invalid workspaceStrategy: ${step.workspaceStrategy}`,
					location: { stepId: step.id, field: 'workspaceStrategy' },
					suggestion: `Must be one of: ${validStrategies.join(', ')}`,
					context: {
						actual: step.workspaceStrategy,
						expected: validStrategies,
						related: validStrategies,
					},
				});
			}
		}

		// Validate inputs is an object
		if (step.inputs !== undefined && typeof step.inputs !== 'object') {
			this.issueCollector.addIssue({
				severity: 'error',
				code: ValidationCode.INVALID_TYPE,
				message: `SubFlow step '${step.id}' inputs must be an object`,
				location: { stepId: step.id, field: 'inputs' },
				context: {
					expected: 'object',
					actual: typeof step.inputs,
				},
			});
		}

		// Validate allowRecursion flag is only used when actually recursive
		if (step.allowRecursion === true && step.flowId !== currentFlowId) {
			this.issueCollector.addIssue({
				severity: 'error',
				code: ValidationCode.INVALID_VALUE,
				message: `SubFlow step '${step.id}' has allowRecursion=true but does not call itself (flowId='${step.flowId}')`,
				location: { stepId: step.id, field: 'allowRecursion' },
				suggestion: 'Remove the unnecessary allowRecursion flag or fix the flowId if recursion was intended',
			});
		}
	}
}
