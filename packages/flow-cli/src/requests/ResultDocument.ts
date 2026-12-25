export type ResultStatus = 'completed' | 'failed' | 'cancelled' | 'refused';

export interface FlowResult {
	v: 1;
	kind: 'flow-result';
	requestId: string;
	status: ResultStatus;
	comment: string;
	executionId?: string;
	outputs?: Record<string, string>;
	ref?: Record<string, unknown>;
	by: string;
	finishedAt: string;
}

export interface ResultInput {
	requestId: string;
	status: ResultStatus;
	comment: string;
	/** Required unless `refused`, where it must be absent. */
	executionId?: string | undefined;
	outputs?: Record<string, string> | undefined;
	ref?: Record<string, unknown> | undefined;
	by: string;
	/** ISO 8601 UTC, from the caller's clock. */
	finishedAt: string;
}

export const RESULT_LIMITS = { maxCommentLength: 2000, maxOutputsBytes: 8 * 1024 } as const;

const OUTPUTS_TRUNCATED_NOTE = ` (outputs truncated to ${RESULT_LIMITS.maxOutputsBytes} bytes)`;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

/** Builds and serializes v1 result documents (rules: docs/flow-request-format.md). Limits are enforced by truncation, never silently: the comment says so. */
export class ResultDocument {
	static build(input: ResultInput): FlowResult {
		ResultDocument.assertConsistent(input);
		let comment = input.comment;
		let outputs: Record<string, string> | undefined;
		if (input.outputs !== undefined) {
			const fitted = ResultDocument.fitOutputs(input.outputs);
			outputs = fitted.outputs;
			if (fitted.truncated) {
				comment += OUTPUTS_TRUNCATED_NOTE;
			}
		}
		if (comment.length > RESULT_LIMITS.maxCommentLength) {
			comment = `${comment.slice(0, RESULT_LIMITS.maxCommentLength - 1)}\u2026`;
		}
		const result: FlowResult = { v: 1, kind: 'flow-result', requestId: input.requestId, status: input.status, comment, by: input.by, finishedAt: input.finishedAt };
		if (input.executionId !== undefined) {
			result.executionId = input.executionId;
		}
		if (outputs !== undefined) {
			result.outputs = outputs;
		}
		if (input.ref !== undefined) {
			result.ref = input.ref;
		}
		return result;
	}

	static serialize(result: FlowResult): string {
		return JSON.stringify(result);
	}

	private static assertConsistent(input: ResultInput): void {
		switch (input.status) {
			case 'refused':
				if (input.executionId !== undefined) {
					throw new Error(`Result ${input.requestId}: a refused result must not carry an executionId (no run was started).`);
				}
				break;
			case 'completed':
			case 'failed':
			case 'cancelled':
				if (input.executionId === undefined || input.executionId === '') {
					throw new Error(`Result ${input.requestId}: status ${input.status} requires the executionId of the run.`);
				}
				break;
			default:
				throw new Error(`Result ${input.requestId}: unknown status ${String(input.status)}.`);
		}
		if (input.comment === '') {
			throw new Error(`Result ${input.requestId}: the comment is empty; a result always says what happened.`);
		}
		if (input.by === '') {
			throw new Error(`Result ${input.requestId}: "by" (worker machine name) is empty; set the worker name.`);
		}
		if (!ISO_UTC.test(input.finishedAt)) {
			throw new Error(`Result ${input.requestId}: finishedAt ${JSON.stringify(input.finishedAt)} is not ISO 8601 UTC.`);
		}
	}

	private static fitOutputs(outputs: Record<string, string>): { outputs: Record<string, string>; truncated: boolean } {
		const fitted: Record<string, string> = {};
		let remaining = RESULT_LIMITS.maxOutputsBytes;
		let truncated = false;
		for (const [key, value] of Object.entries(outputs)) {
			const size = Buffer.byteLength(value, 'utf8');
			if (size <= remaining) {
				fitted[key] = value;
				remaining -= size;
				continue;
			}
			truncated = true;
			if (remaining > 0) {
				fitted[key] = ResultDocument.cutToBytes(value, remaining);
				remaining = 0;
			}
		}
		return { outputs: fitted, truncated };
	}

	private static cutToBytes(value: string, maxBytes: number): string {
		let cut = value.slice(0, maxBytes);
		while (Buffer.byteLength(cut, 'utf8') > maxBytes) {
			cut = cut.slice(0, -1);
		}
		const last = cut.charCodeAt(cut.length - 1);
		// Never end on half of a surrogate pair.
		return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
	}
}
