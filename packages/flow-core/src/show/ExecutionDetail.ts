import { formatOrigin } from '@wadeck-app/project-sdk';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { versionDetailLineOf } from '../definitions/RecordedVersion.js';
import { FlowCoreError, errorMessage } from '../errors.js';
import { looksLikeExecutionId } from '../execution/ExecutionId.js';
import type { ExecutionState, StepState } from '../execution/ExecutionState.js';
import { SKIPPED_LABEL, skipReasonOf } from '../execution/StepSkip.js';
import { formatDuration, formatStartedUtc } from '../history/ExecutionFormat.js';
import { type ProjectLookup, projectLabelOf } from '../project/ProjectLabel.js';
import { RECOVERED_RUN_HINT } from '../view/OutcomeHints.js';
import { isPaused, pausedLines } from '../view/PausedText.js';
import { isWaitingForWorkspace, statusLabelOf, workspaceWaitLines } from '../view/WorkspaceWaitText.js';
import { executionRequirementLines, stepRecordedRequirementLines } from './RequirementLines.js';
import { renderStepCostLines, renderTotalCostLine } from './StepCostLines.js';
import { stepDeferralLines } from './StepDeferralLines.js';
import { renderStepIoLines } from './StepIoLines.js';

/** Default number of trailing characters printed for a failed step's stdout/stderr. */
export const DEFAULT_TAIL_CHARS = 2000;

export interface ResolvedExecution {
	record: ExecutionState;
	filePath: string;
}

export interface RenderOptions {
	/** Max trailing characters of stdout/stderr per failed step. Ignored when `full` is set. */
	tail: number;
	full: boolean;
	/** Also print what each step received and produced (`flow show --io`). Off by default to keep the output small. */
	io?: boolean;
	/** Names the project of the record in a `Project:` line; without it the line shows the bare id. */
	projectLookup?: ProjectLookup;
}

export type ExecutionLookupErrorKind = 'invalid-id' | 'not-found' | 'ambiguous' | 'corrupt' | 'invalid-record';

/** Thrown for every resolution failure; the message is already actionable and `kind` tells which one. */
export class ExecutionLookupError extends FlowCoreError {
	constructor(
		message: string,
		override readonly kind: ExecutionLookupErrorKind
	) {
		super(message, kind);
	}
}

/**
 * Finds the execution file for an id or a unique id prefix, then parses it.
 * Matching is done on file names (`<id>.json`) so unrelated, possibly huge, files are never read.
 */
export function resolveExecution(executionsDir: string, idOrPrefix: string): ResolvedExecution {
	if (!looksLikeExecutionId(idOrPrefix)) {
		throw new ExecutionLookupError(
			`'${idOrPrefix}' is not a valid execution id (expected lowercase letters/digits).`,
			'invalid-id'
		);
	}
	const ids = fs.existsSync(executionsDir)
		? fs
				.readdirSync(executionsDir)
				.filter(f => f.endsWith('.json'))
				.map(f => f.slice(0, -'.json'.length))
		: [];
	const exact = ids.filter(id => id === idOrPrefix);
	const matches = exact.length === 1 ? exact : ids.filter(id => id.startsWith(idOrPrefix));
	if (matches.length === 0) {
		throw new ExecutionLookupError(`No execution matches '${idOrPrefix}' in ${executionsDir}.`, 'not-found');
	}
	if (matches.length > 1) {
		throw new ExecutionLookupError(
			`Ambiguous execution id prefix '${idOrPrefix}' matches ${matches.length} executions: ${matches.sort().join(', ')}. ` +
				'Use a longer prefix.',
			'ambiguous'
		);
	}
	const filePath = path.join(executionsDir, `${matches[0]}.json`);
	let record: ExecutionState;
	try {
		record = JSON.parse(fs.readFileSync(filePath, 'utf8')) as ExecutionState;
	} catch (err) {
		throw new ExecutionLookupError(
			`Cannot read execution file ${filePath}: ${errorMessage(err)}. ` +
				'The file is corrupt or unreadable; inspect or delete it.',
			'corrupt'
		);
	}
	if (!record || typeof record !== 'object' || typeof record.steps !== 'object' || record.steps === null) {
		throw new ExecutionLookupError(
			`Execution file ${filePath} is not a valid execution record (missing 'steps'). Inspect or delete it.`,
			'invalid-record'
		);
	}
	return { record, filePath };
}

/** Keeps the last `tail` characters; the marker tells how much was dropped and where the full text lives. */
export function tailText(text: string, tail: number, filePath: string): string {
	if (text.length <= tail) {
		return text;
	}
	const dropped = text.length - tail;
	return `(${dropped} more chars, see ${filePath}) ...${text.slice(-tail)}`;
}

function indent(text: string, prefix: string): string {
	return text
		.split('\n')
		.map(line => prefix + line)
		.join('\n');
}

function stepDuration(step: StepState): string {
	if (!step.startedAt) {
		return '-';
	}
	return formatDuration(step.startedAt, step.completedAt ?? null);
}

/** `  attempts: 3 (total 4m58s)` when the step ran more than once; the duration above is the last attempt only. */
function attemptsLabel(step: StepState): string {
	if (!step.attempts || step.attempts < 2) {
		return '';
	}
	const lastMs =
		step.startedAt && step.completedAt
			? new Date(step.completedAt).getTime() - new Date(step.startedAt).getTime()
			: 0;
	const base = new Date(0).toISOString();
	const total = formatDuration(base, new Date((step.priorAttemptsMs ?? 0) + lastMs).toISOString());
	return `  attempts: ${step.attempts} (total ${total})`;
}

function modelOf(step: StepState): string | undefined {
	const meta = step.meta;
	return meta && 'model' in meta ? (meta as { model: string }).model : undefined;
}

export function renderExecutionDetail({ record, filePath }: ResolvedExecution, options: RenderOptions): string {
	const lines: string[] = [];
	lines.push(`Execution: ${record.executionId}`);
	lines.push(`Flow:      ${record.flowId}`);
	const projectLabel = projectLabelOf(record, options.projectLookup);
	if (projectLabel !== undefined) {
		lines.push(`Project:   ${projectLabel}`);
	}
	if (record.origin !== undefined) {
		lines.push(`Started from: ${formatOrigin(record.origin)}`);
	}
	if (record.workspaceDir !== undefined) {
		lines.push(`Workspace: ${record.workspaceDir}`);
	}
	lines.push(`Version:   ${versionDetailLineOf(record)}`);
	lines.push(`File:      ${record.flowFile}`);
	lines.push(`Status:    ${statusLabelOf(record)}`);
	lines.push(...workspaceWaitLines(record));
	lines.push(...pausedLines(record));
	lines.push(`Started:   ${formatStartedUtc(record.startedAt)}`);
	if (record.completedAt) {
		lines.push(`Completed: ${formatStartedUtc(record.completedAt)}`);
	}
	lines.push(`Duration:  ${formatDuration(record.startedAt, record.completedAt)}`);
	lines.push(...executionRequirementLines(record.requirements));
	// lastError is the last step failure ever seen; on a completed run it is a recovered retry, not the outcome.
	if (record.lastError) {
		if (record.status === 'completed') {
			lines.push(`Last error (recovered, run completed): ${record.lastError}`);
			// Same sentence as the web UI tooltip of "ok, recovered"; indented under the value column
			lines.push(`           ${RECOVERED_RUN_HINT}`);
		} else {
			lines.push(`Error:     ${record.lastError}`);
		}
	}
	lines.push(`Record:    ${filePath}`);
	if (isWaitingForWorkspace(record)) {
		lines.push('');
		lines.push(
			'Note: execution has not started: it waits for a free workspace and has done no work (all steps are pending).'
		);
	} else if (isPaused(record)) {
		lines.push('');
		lines.push(
			'Note: execution is paused: no new step starts, the steps already running finish. Resume with: flow unpause ' +
				record.executionId
		);
	} else if (record.status === 'running' || record.status === 'queued') {
		lines.push('');
		lines.push(`Note: execution is still ${record.status}; steps below are a snapshot and may change.`);
	}
	lines.push('');
	lines.push('Steps:');

	for (const [stepId, step] of Object.entries(record.steps)) {
		const name = step.injected ? `${stepId}*` : stepId;
		const model = modelOf(step);
		const skipReason = skipReasonOf(step);
		// A step that did not run shows "skipped", never "completed", and no attempts: it had none.
		lines.push(
			`  ${name}  [${skipReason === undefined ? step.status : SKIPPED_LABEL}]  ${stepDuration(step)}${model ? `  model: ${model}` : ''}${step.wave === undefined ? '' : `  wave: ${step.wave}`}${skipReason === undefined ? attemptsLabel(step) : ''}`
		);
		for (const [i, relaunch] of (step.relaunches ?? []).entries()) {
			const firstLine = relaunch.feedback.split('\n').find(l => l.trim() !== '') ?? '';
			lines.push(
				`      relaunch ${i + 1} (sub-step failed) ${formatStartedUtc(relaunch.at)}: ${firstLine.slice(0, 160)}`
			);
		}
		lines.push(...stepDeferralLines(step, '      '));
		lines.push(...stepRecordedRequirementLines(record.requirements, stepId, '      '));
		if (skipReason !== undefined) {
			lines.push(`      skipped: ${skipReason}`);
		}
		if (step.error) {
			lines.push(`      error: ${step.error}`);
		}
		if (step.frameTruncated !== undefined && step.frameTruncated.length > 0) {
			const dropped = step.frameTruncated.reduce((sum, t) => sum + t.originalBytes - t.keptBytes, 0);
			lines.push(
				`      diagnostics truncated (${dropped} bytes dropped): ${step.frameTruncated.map(t => t.field).join(', ')} (the worker cut them to fit the 1 MiB message limit; declared outputs are intact)`
			);
		}
		lines.push(...renderStepCostLines(step, '      '));
		if (options.io === true) {
			lines.push(...renderStepIoLines(step));
		}
		if (step.status === 'failed') {
			for (const [label, text] of [
				['stdout', step.stdout],
				['stderr', step.stderr],
			] as const) {
				if (!text) {
					continue;
				}
				lines.push(`      ${label}:`);
				lines.push(indent(options.full ? text : tailText(text, options.tail, filePath), '        '));
			}
		}
	}
	const totalLine = renderTotalCostLine(Object.values(record.steps), '  ');
	if (totalLine !== undefined) {
		lines.push('');
		lines.push(totalLine);
	}
	if (Object.values(record.steps).some(s => s.injected)) {
		lines.push('');
		lines.push('  * = dynamically injected step');
	}
	return lines.join('\n');
}
