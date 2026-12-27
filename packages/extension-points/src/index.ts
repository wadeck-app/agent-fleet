// violations-suppress: ts/no-barrel-index public API entry point for workspace package -- 27 import sites
// Convenience re-export of latest extension point interfaces per spec.
export type {
	WorkspaceProvider,
	WorkspaceRequest,
	WorkspaceHandle,
	WorkspaceWaitInfo,
	WorkspaceAdoptRequest,
} from './workspace/v1.js';
export type { ApprovalProvider, InputRequest, ChoiceRequest, ApprovalRequest } from './approval/v1.js';
export type { ProjectResolutionProvider, ProjectResolution } from './project-resolution/v1.js';
export type { WorkerSourceProvider, WorkerRequest, WorkerObtainResult } from './worker-source/v1.js';
export type {
	WorkerTypeFactory,
	WorkerTypeInstance,
	WorkerTypeContext,
	RunEndEvent,
	RunEndReason,
} from './worker-type/v1.js';
export type { AuthenticationProvider, AuthenticationRequest, AuthenticationResult } from './authentication/v1.js';
export type {
	WorkerAcceptanceProvider,
	WorkerAcceptanceRequest,
	WorkerCandidate,
	StepPlacement,
} from './worker-acceptance/v1.js';
export type { StepDistributionProvider } from './step-distribution/v1.js';
export type { ProvisioningProvider, ProvisioningRequest, ProvisioningDecision } from './provisioning/v1.js';
export type {
	InteractivityPolicyProvider,
	InteractivityRequest,
	InteractivityDecision,
} from './interactivity-policy/v1.js';
export type { PluginManifest, PluginImplementation } from './manifest.js';
export { SENSITIVE_FIELDS } from './sensitiveFields.js';
export {
	validateWorkspacePath,
	validateBaseDir,
	resolveWorkspaceFolder,
	validateTaskIdForBranchName,
	validateBranchNamePrefix,
} from './workspace/pathValidation.js';
export { hardenedGit, HARDENED_GIT_MUTATING_CONFIG, HARDENED_GIT_READING_CONFIG } from './git/HardenedGit.js';
export type { HardenedGitCommand, HardenedGitOptions } from './git/HardenedGit.js';
export {
	blankFilterDriverConfig,
	FILTER_DRIVER_LISTING_ARGS,
	FilterDriverListingError,
	neutralizeFilterDrivers,
	parseUntrustedFilterDriverNames,
} from './git/HardenedGitFilters.js';
export type { FilterListingExec } from './git/HardenedGitFilters.js';
export { releaseWorkspace } from './workspace/releaseWorkspace.js';
