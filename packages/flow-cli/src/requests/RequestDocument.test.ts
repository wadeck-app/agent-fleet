import { describe, expect, it } from 'vitest';

import { RequestDocument } from './RequestDocument.js';
import { RequestRejectedError } from './RequestRejectedError.js';

function valid(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		v: 1,
		kind: 'flow-request',
		requestId: 'k4b48rqg',
		flow: 'sandbox-claude-3plus2',
		project: 'todo',
		params: { title: 'Fix the login test' },
		requester: 'task-owner',
		ref: { kind: 'task', id: 'k4b48rqg' },
		createdAt: '2026-12-25T11:00:00Z',
		...overrides,
	};
}

function rejection(raw: string): RequestRejectedError {
	try {
		RequestDocument.parse(raw);
	} catch (error) {
		expect(error).toBeInstanceOf(RequestRejectedError);
		return error as RequestRejectedError;
	}
	throw new Error('expected the document to be rejected');
}

describe('RequestDocument.parse', () => {
	it('accepts the documented example', () => {
		const request = RequestDocument.parse(JSON.stringify(valid()));
		expect(request).toEqual(valid());
	});

	it('accepts a versioned flow, a fractional createdAt, empty params and no ref', () => {
		const doc = valid({ flow: 'a@1.2.3', createdAt: '2026-12-25T11:00:00.123Z', params: {} });
		delete doc.ref;
		const request = RequestDocument.parse(JSON.stringify(doc));
		expect(request.flow).toBe('a@1.2.3');
		expect(request.ref).toBeUndefined();
	});

	it('ignores unknown extra fields (a new optional field keeps v 1)', () => {
		expect(RequestDocument.parse(JSON.stringify(valid({ extra: 1 }))).requestId).toBe('k4b48rqg');
	});

	const refusals: Array<[string, Record<string, unknown>, RegExp]> = [
		['unknown v', { v: 2 }, /version 2/],
		['missing v', { v: undefined }, /version undefined|version/],
		['wrong kind', { kind: 'other' }, /kind/],
		['requestId bad charset', { requestId: 'a b' }, /requestId/],
		['requestId too long', { requestId: 'a'.repeat(65) }, /requestId/],
		['requestId empty', { requestId: '' }, /requestId/],
		['flow missing', { flow: undefined }, /"flow"/],
		['flow with space', { flow: 'a b' }, /"flow"/],
		['flow bad version', { flow: 'a@1.2' }, /"flow"/],
		['project missing', { project: '' }, /"project"/],
		['params not an object', { params: 'x' }, /"params"/],
		['params array', { params: ['x'] }, /"params"/],
		['params non-string value', { params: { n: 1 } }, /params\.n/],
		['requester too long', { requester: 'r'.repeat(81) }, /requester/],
		['requester missing', { requester: undefined }, /requester/],
		['ref not an object', { ref: 'x' }, /"ref"/],
		['ref too big', { ref: { blob: 'x'.repeat(1100) } }, /"ref" is/],
		['createdAt not ISO', { createdAt: 'yesterday' }, /createdAt/],
		['createdAt not UTC', { createdAt: '2026-12-25T11:00:00+01:00' }, /createdAt/],
		['createdAt impossible', { createdAt: '2026-13-45T11:00:00Z' }, /createdAt/],
	];

	it.each(refusals)('refuses %s with a cause and a fix', (_name, overrides, cause) => {
		const error = rejection(JSON.stringify(valid(overrides)));
		expect(error.reason).toMatch(cause);
		expect(error.fix.length).toBeGreaterThan(5);
		expect(error.message).toContain('Fix:');
	});

	it('accepts the limits exactly: requestId 64, requester 80', () => {
		const request = RequestDocument.parse(JSON.stringify(valid({ requestId: 'a'.repeat(64), requester: 'r'.repeat(80) })));
		expect(request.requestId).toHaveLength(64);
	});

	it('refuses a document over 16 KiB and still reports the readable requestId', () => {
		const error = rejection(JSON.stringify(valid({ params: { big: 'x'.repeat(17 * 1024) } })));
		expect(error.reason).toMatch(/limit is 16384/);
		expect(error.requestId).toBe('k4b48rqg');
	});

	it('reports the requestId of an invalid but readable document', () => {
		expect(rejection(JSON.stringify(valid({ v: 9 }))).requestId).toBe('k4b48rqg');
	});

	it('refuses broken JSON, extracting the requestId when still visible', () => {
		const error = rejection('{"v":1,"requestId":"abc-1", oops');
		expect(error.reason).toMatch(/not valid JSON/);
		expect(error.requestId).toBe('abc-1');
	});

	it('refuses broken JSON without requestId, with none reported', () => {
		expect(rejection('not json at all').requestId).toBeUndefined();
	});

	it('refuses a non-object JSON value', () => {
		expect(rejection('[1]').reason).toMatch(/not a JSON object/);
	});

	it('does not report an unreadable requestId', () => {
		expect(rejection(JSON.stringify(valid({ requestId: 'bad id' }))).requestId).toBeUndefined();
	});
});
