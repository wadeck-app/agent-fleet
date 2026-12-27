import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import { RequestRejectedError } from './RequestRejectedError.js';

export interface FlowRequest {
	v: 1;
	kind: 'flow-request';
	requestId: string;
	flow: string;
	project: string;
	params: Record<string, string>;
	requester: string;
	ref?: Record<string, unknown>;
	createdAt: string;
}

export const REQUEST_LIMITS = {
	maxDocumentBytes: 16 * 1024,
	maxRequestIdLength: 64,
	maxRequesterLength: 80,
	maxRefBytes: 1024,
} as const;

const REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;
/** Fallback for a document that is not valid JSON but still shows its id. */
const READABLE_REQUEST_ID = /"requestId"\s*:\s*"([A-Za-z0-9._-]{1,64})"/;
const FLOW_REFERENCE = /^[^\s@]+(?:@\d+\.\d+\.\d+)?$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const FORMAT_DOC = 'see docs/flow-request-format.md';

/** Parses and validates a raw v1 request document (rules: docs/flow-request-format.md). */
export class RequestDocument {
	static parse(raw: string): FlowRequest {
		const requestId = RequestDocument.readRequestId(raw);
		const reject = (reason: string, fix: string): RequestRejectedError => new RequestRejectedError(reason, fix, requestId);

		const size = Buffer.byteLength(raw, 'utf8');
		if (size > REQUEST_LIMITS.maxDocumentBytes) {
			throw reject(`The document is ${size} bytes, the limit is ${REQUEST_LIMITS.maxDocumentBytes}.`, 'Send less data in params and ref.');
		}
		let value: unknown;
		try {
			value = JSON.parse(raw);
		} catch (error) {
			throw reject(`The document is not valid JSON (${getBareErrorMessage(error)}).`, `Send one UTF-8 JSON object, ${FORMAT_DOC}.`);
		}
		if (!RequestDocument.isRecord(value)) {
			throw reject('The document is not a JSON object.', `Send one JSON object, ${FORMAT_DOC}.`);
		}
		if (value.v !== 1) {
			throw reject(
				`Unsupported document version ${JSON.stringify(value.v)}; this worker understands v 1 only.`,
				'Send v 1, or run "flow cli update" on the worker if your version is newer.',
			);
		}
		if (value.kind !== 'flow-request') {
			throw reject(`"kind" is ${JSON.stringify(value.kind)}, expected "flow-request".`, 'Set "kind" to "flow-request".');
		}
		const id = value.requestId;
		if (typeof id !== 'string' || !REQUEST_ID.test(id)) {
			throw reject(
				`"requestId" must be 1 to ${REQUEST_LIMITS.maxRequestIdLength} characters of [A-Za-z0-9._-].`,
				'Choose a requestId within that charset and length.',
			);
		}
		const flow = RequestDocument.requireString(value, 'flow', reject);
		if (!FLOW_REFERENCE.test(flow)) {
			throw reject(`"flow" is ${JSON.stringify(flow)}, expected "<id>" or "<id>@x.y.z" without spaces.`, 'Use a flow id, optionally with @x.y.z.');
		}
		const project = RequestDocument.requireString(value, 'project', reject);
		const params = RequestDocument.readParams(value.params, reject);
		const requester = RequestDocument.requireString(value, 'requester', reject);
		if (requester.length > REQUEST_LIMITS.maxRequesterLength) {
			throw reject(`"requester" is ${requester.length} characters, the limit is ${REQUEST_LIMITS.maxRequesterLength}.`, 'Shorten "requester".');
		}
		const ref = RequestDocument.readRef(value.ref, reject);
		const createdAt = RequestDocument.requireString(value, 'createdAt', reject);
		if (!ISO_UTC.test(createdAt) || Number.isNaN(Date.parse(createdAt))) {
			throw reject(`"createdAt" is ${JSON.stringify(createdAt)}, expected ISO 8601 UTC such as 2026-12-25T11:00:00Z.`, 'Send "createdAt" as ISO 8601 UTC.');
		}
		const request: FlowRequest = { v: 1, kind: 'flow-request', requestId: id, flow, project, params, requester, createdAt };
		if (ref !== undefined) {
			request.ref = ref;
		}
		return request;
	}

	/** The id when readable, even if the rest of the document is invalid. */
	static readRequestId(raw: string): string | undefined {
		try {
			const value: unknown = JSON.parse(raw);
			if (RequestDocument.isRecord(value) && typeof value.requestId === 'string' && REQUEST_ID.test(value.requestId)) {
				return value.requestId;
			}
			return undefined;
		} catch {
			return READABLE_REQUEST_ID.exec(raw)?.[1];
		}
	}

	private static isRecord(value: unknown): value is Record<string, unknown> {
		return typeof value === 'object' && value !== null && !Array.isArray(value);
	}

	private static requireString(
		value: Record<string, unknown>,
		field: string,
		reject: (reason: string, fix: string) => RequestRejectedError,
	): string {
		const entry = value[field];
		if (typeof entry !== 'string' || entry.length === 0) {
			throw reject(`"${field}" is missing or not a non-empty string.`, `Set "${field}" to a non-empty string.`);
		}
		return entry;
	}

	private static readParams(
		params: unknown,
		reject: (reason: string, fix: string) => RequestRejectedError,
	): Record<string, string> {
		if (!RequestDocument.isRecord(params)) {
			throw reject('"params" is missing or not an object.', 'Set "params" to a flat object of string values (use {} for none).');
		}
		const result: Record<string, string> = {};
		for (const [key, entry] of Object.entries(params)) {
			if (typeof entry !== 'string') {
				throw reject(`"params.${key}" is not a string.`, `Send "params.${key}" as a string; params are flat and string-only.`);
			}
			result[key] = entry;
		}
		return result;
	}

	private static readRef(
		ref: unknown,
		reject: (reason: string, fix: string) => RequestRejectedError,
	): Record<string, unknown> | undefined {
		if (ref === undefined) {
			return undefined;
		}
		if (!RequestDocument.isRecord(ref)) {
			throw reject('"ref" is not an object.', 'Send "ref" as a JSON object, or omit it.');
		}
		const size = Buffer.byteLength(JSON.stringify(ref), 'utf8');
		if (size > REQUEST_LIMITS.maxRefBytes) {
			throw reject(`"ref" is ${size} bytes, the limit is ${REQUEST_LIMITS.maxRefBytes}.`, 'Keep only the identifiers you need back in "ref".');
		}
		return ref;
	}
}
