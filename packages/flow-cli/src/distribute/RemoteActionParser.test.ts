import { RemoteActionParser } from './RemoteActionParser.js';
import { RemoteUsageError } from './RemoteCommandLine.js';

describe('RemoteActionParser', () => {
	it('parses status, show and versions', () => {
		expect(RemoteActionParser.parse('status', [])).toEqual({ kind: 'status' });
		expect(RemoteActionParser.parse('show', ['f'])).toEqual({ kind: 'show', flowId: 'f' });
		expect(RemoteActionParser.parse('versions', ['f'])).toEqual({ kind: 'versions', flowId: 'f' });
	});

	it('parses the history options in any order', () => {
		expect(
			RemoteActionParser.parse('history', [
				'--id',
				'ab',
				'-n',
				'5',
				'--offset',
				'1',
				'--status',
				'failed',
				'--flow',
				'f',
			])
		).toEqual({
			kind: 'history',
			limit: '5',
			offset: '1',
			status: 'failed',
			flow: 'f',
			id: 'ab',
		});
		expect(RemoteActionParser.parse('history', ['--limit', '2'])).toEqual({ kind: 'history', limit: '2' });
	});

	it('parses run with repeated inputs', () => {
		expect(
			RemoteActionParser.parse('run', [
				'f@1.0.0',
				'-i',
				'a=1',
				'--input',
				'b=2',
				'-p',
				'p',
				'--wait',
				'--timeout',
				'5m',
			])
		).toEqual({
			kind: 'run',
			ref: 'f@1.0.0',
			inputs: ['a=1', 'b=2'],
			project: 'p',
			wait: true,
			timeout: '5m',
		});
		expect(RemoteActionParser.parse('run', ['f'])).toEqual({ kind: 'run', ref: 'f', inputs: [], wait: false });
	});

	it.each(['start', 'stop', 'prune'])('refuses %s with its reason', action => {
		expect(() => RemoteActionParser.parse(action, [])).toThrow(/does not support .* Run it on the target itself/);
	});

	it('refuses an unknown command and lists the supported ones', () => {
		expect(() => RemoteActionParser.parse('cost', [])).toThrow(
			/Unknown remote command "cost".*status, history, show, versions, run/
		);
	});

	it.each([
		['status', ['x'], /takes no argument/],
		['status', ['--json'], /not an option/],
		['show', [], /exactly 1 argument/],
		['show', ['a', 'b'], /exactly 1 argument/],
		['show', ['-x'], /takes none/],
		['run', [], /exactly 1 argument/],
		['run', ['f', '--bogus'], /Allowed: -i, --input, -p, --project, --wait, --timeout/],
		['run', ['f', '-i'], /needs a value/],
		['run', ['f', '-p', 'a', '-p', 'b'], /given twice/],
		['history', ['-n', '1', '-n', '2'], /given twice/],
		['history', ['extra'], /takes no argument/],
	])('refuses %s %j', (action, tokens, message) => {
		expect(() => RemoteActionParser.parse(action, tokens)).toThrow(RemoteUsageError);
		expect(() => RemoteActionParser.parse(action, tokens)).toThrow(message);
	});
});
