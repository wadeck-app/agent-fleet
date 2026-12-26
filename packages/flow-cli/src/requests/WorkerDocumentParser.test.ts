import { describe, expect, it } from 'vitest';

import { REGISTRATION_BODY_MAX_BYTES, WorkerDocumentParser } from './WorkerDocumentParser.js';

describe('WorkerDocumentParser.registrationBody', () => {
	it('reads a valid body', () => {
		expect(WorkerDocumentParser.registrationBody('{"version":"1.0","flows":[{"flow":"build","project":"app"}]}')).toEqual({ version: '1.0', flows: [{ flow: 'build', project: 'app' }] });
	});

	it('accepts no flow', () => {
		expect(WorkerDocumentParser.registrationBody('{"version":"1","flows":[]}').flows).toEqual([]);
	});

	it.each([
		['not JSON', 'nope', /not valid JSON/],
		['an array', '[]', /must be a JSON object/],
		['an unknown key', '{"version":"1","flows":[],"x":1}', /unknown key "x"/],
		['a missing version', '{"flows":[]}', /"version" must be/],
		['an empty version', '{"version":"","flows":[]}', /"version" must be/],
		['flows not an array', '{"version":"1","flows":{}}', /must be an array/],
		['a flow with an extra key', '{"version":"1","flows":[{"flow":"a","project":"b","c":1}]}', /unknown key "c"/],
		['a control character', '{"version":"1","flows":[{"flow":"a\\u0007","project":"b"}]}', /control characters/],
		['a long name', `{"version":"1","flows":[{"flow":"${'a'.repeat(129)}","project":"b"}]}`, /at most 128/],
		['a repeated flow', '{"version":"1","flows":[{"flow":"a","project":"b"},{"flow":"a","project":"b"}]}', /repeats the flow/],
		['too many bytes', ' '.repeat(REGISTRATION_BODY_MAX_BYTES + 1), /bytes, over the 4096/],
	])('refuses %s', (_name, raw, message) => {
		expect(() => WorkerDocumentParser.registrationBody(raw)).toThrow(message);
	});
});
