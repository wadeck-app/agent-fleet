import { RemoteResultReader } from './RemoteResultReader.js';

const result = (overrides: Record<string, unknown> = {}) =>
	JSON.stringify({
		type: 'result',
		code: 'ok',
		message: 'done',
		id: 'u',
		exitCode: 0,
		stdout: 'out',
		stderr: 'err',
		timedOut: false,
		truncated: false,
		outputNotUtf8: false,
		durationMs: 3,
		...overrides,
	});
const noCommand = (type: string, code: string, extra: Record<string, unknown> = {}) =>
	JSON.stringify({
		type,
		code,
		message: 'm',
		exitCode: null,
		stdout: '',
		stderr: '',
		timedOut: false,
		truncated: false,
		...extra,
	});

describe('RemoteResultReader', () => {
	it('reads a successful result', () => {
		expect(RemoteResultReader.read(result())).toEqual({ kind: 'success', stdout: 'out', stderr: 'err' });
	});

	it('reads a non-zero exit code', () => {
		expect(RemoteResultReader.read(result({ exitCode: 3 }))).toEqual({
			kind: 'remote-failure',
			exitCode: 3,
			stdout: 'out',
			stderr: 'err',
		});
	});

	it('reports truncation before anything else, also with a null exit code', () => {
		expect(RemoteResultReader.read(result({ truncated: true, exitCode: null }))).toEqual({
			kind: 'truncated',
			stdout: 'out',
			stderr: 'err',
		});
	});

	it('reports a time out by flag or by code', () => {
		expect(
			RemoteResultReader.read(result({ timedOut: true, exitCode: null, code: 'timeout', message: 'slow' }))
		).toMatchObject({
			kind: 'timed-out',
			code: 'timeout',
			message: 'slow',
		});
		expect(RemoteResultReader.read(result({ code: 'timeout', exitCode: null }))).toMatchObject({
			kind: 'timed-out',
		});
	});

	it('refuses to guess when the exit code is null without cause', () => {
		expect(RemoteResultReader.read(result({ exitCode: null }))).toMatchObject({ kind: 'unreadable' });
	});

	it('reads a refusal with its reason', () => {
		expect(RemoteResultReader.read(noCommand('refused', 'refused:not-allowed', { reason: 'not-listed' }))).toEqual({
			kind: 'refused',
			code: 'refused:not-allowed',
			message: 'm',
			reason: 'not-listed',
		});
		expect(RemoteResultReader.read(noCommand('refused', 'denied'))).toMatchObject({
			kind: 'refused',
			reason: undefined,
		});
	});

	it('reads a failure of machine', () => {
		expect(RemoteResultReader.read(noCommand('error', 'unreachable'))).toEqual({
			kind: 'error',
			code: 'unreachable',
			message: 'm',
		});
		expect(RemoteResultReader.read(noCommand('error', 'timeout'))).toMatchObject({
			kind: 'error',
			code: 'timeout',
		});
	});

	it.each([
		['not JSON', 'oops'],
		['empty', ''],
		['an array', '[]'],
		['null', 'null'],
		['no type', JSON.stringify({ code: 'ok', message: 'm' })],
		['a number message', JSON.stringify({ type: 'error', code: 'failed', message: 1 })],
		['unknown type', noCommand('weird', 'ok')],
		['unknown result code', result({ code: 'new-code' })],
		['unknown refused code', noCommand('refused', 'refused:new')],
		['unknown error code', noCommand('error', 'new')],
		['result code on a refusal', noCommand('refused', 'ok')],
		['a refusal code on a result', result({ code: 'denied' })],
		['a result without stdout', result({ stdout: undefined })],
		['a string exit code', result({ exitCode: '0' })],
		['a non boolean truncated', result({ truncated: 'no' })],
		['a non string reason', noCommand('refused', 'denied', { reason: 4 })],
	])('is unreadable for %s and keeps the raw text', (_name, raw) => {
		const outcome = RemoteResultReader.read(raw);
		expect(outcome).toMatchObject({ kind: 'unreadable', raw });
	});
});
