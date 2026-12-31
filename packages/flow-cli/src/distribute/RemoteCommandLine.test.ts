import { type RemoteAction, RemoteCommandLine, RemoteUsageError } from './RemoteCommandLine.js';

const build = (action: RemoteAction, extra: { machine?: string; shell?: string } = {}) =>
	RemoteCommandLine.build({
		machine: extra.machine ?? 'box',
		...(extra.shell === undefined ? {} : { shell: extra.shell }),
		action,
	});

describe('RemoteCommandLine', () => {
	describe('command strings', () => {
		it('builds every action with the documented option order', () => {
			expect(build({ kind: 'status' }).command).toBe('flow status');
			expect(build({ kind: 'show', flowId: 'my.flow' }).command).toBe('flow show my.flow --json');
			expect(build({ kind: 'versions', flowId: 'my-flow' }).command).toBe('flow versions my-flow');
			expect(build({ kind: 'history' }).command).toBe('flow history --json');
			expect(
				build({ kind: 'history', id: 'ab12', flow: 'f', status: 'failed', offset: '0', limit: '20' }).command
			).toBe('flow history --json -n 20 --offset 0 --status failed --flow f --id ab12');
			expect(
				build({
					kind: 'run',
					ref: 'f@1.2.3',
					inputs: ['a=1', 'b=x.y'],
					project: 'proj',
					wait: true,
					timeout: '10m',
				}).command
			).toBe('flow run f@1.2.3 -i a=1 -i b=x.y -p proj --wait --timeout 10m --json');
			expect(build({ kind: 'run', ref: 'f', inputs: [], wait: false }).command).toBe('flow run f --json');
		});

		it('builds the machine arguments with the command as the last argument after --', () => {
			const invocation = build({ kind: 'status' }, { shell: 'sh', machine: 'my-box' });
			expect(invocation.carrierArgs).toEqual(['run', 'my-box', '--shell', 'sh', '--json', '--', 'flow status']);
			expect(invocation.kind).toBe('status');
			expect(build({ kind: 'status' }).carrierArgs).toEqual(['run', 'box', '--json', '--', 'flow status']);
		});
	});

	describe('validation', () => {
		const refused = (action: RemoteAction, extra?: { machine?: string; shell?: string }) => {
			try {
				build(action, extra);
			} catch (err) {
				expect(err).toBeInstanceOf(RemoteUsageError);
				return (err as Error).message;
			}
			throw new Error('expected a RemoteUsageError');
		};

		it.each(['a b', 'a;b', 'a$(x)', '-x', '', 'a..b', 'a.', '.a', 'a"b', 'é', 'a'.repeat(65)])(
			'refuses flow id %j naming the value',
			value => {
				const message = refused({ kind: 'show', flowId: value });
				expect(message).toContain(`"${value}"`);
				expect(message).toContain('Allowed:');
				expect(message).toContain('never quoted or escaped');
			}
		);

		it('accepts a 64 characters flow id', () => {
			expect(build({ kind: 'versions', flowId: 'a'.repeat(64) }).command).toBe(`flow versions ${'a'.repeat(64)}`);
		});

		it.each(['-1', '01', '1.5', '0x10', '2147483648', '', 'a', '1 2', '12345678901'])(
			'refuses integer %j',
			value => {
				expect(refused({ kind: 'history', limit: value })).toContain('-n');
				expect(refused({ kind: 'history', offset: value })).toContain('--offset');
			}
		);

		it('accepts the integer bounds', () => {
			expect(build({ kind: 'history', limit: '0', offset: '2147483647' }).command).toBe(
				'flow history --json -n 0 --offset 2147483647'
			);
		});

		it('refuses a status outside the enum', () => {
			expect(refused({ kind: 'history', status: 'paused' })).toContain('completed, failed, running, queued');
		});

		it.each(['AB12', 'xyz', '', 'a'.repeat(65), '12 34'])('refuses execution id %j', value => {
			expect(refused({ kind: 'history', id: value })).toContain('--id');
		});

		it.each(['1.2', 'v1.2.3', '1.2.3.4', '1.2.x', '', '1.2.3-beta'])('refuses version %j', version => {
			expect(refused({ kind: 'run', ref: `f@${version}`, inputs: [], wait: false })).toContain('flow version');
		});

		it('refuses a bad id before @', () => {
			expect(refused({ kind: 'run', ref: 'a b@1.2.3', inputs: [], wait: false })).toContain('flow id (before @)');
		});

		it.each(['novalue', '=v', 'k k=v', 'k=a b', 'k=a=b', 'k=', 'k=$x', "k='x'", 'k=-x', 'k=a;b', 'k=é'])(
			'refuses input %j',
			value => {
				expect(refused({ kind: 'run', ref: 'f', inputs: [value], wait: false })).toContain('-i');
			}
		);

		it.each(['10', '0s', '10x', 'm', '1m1s', '366d', '9999999999d', '-5s'])('refuses timeout %j', value => {
			expect(refused({ kind: 'run', ref: 'f', inputs: [], wait: true, timeout: value })).toContain('--timeout');
		});

		it('accepts the longest timeout', () => {
			expect(build({ kind: 'run', ref: 'f', inputs: [], wait: true, timeout: '365d' }).command).toContain(
				'--timeout 365d'
			);
		});

		it('refuses --timeout without --wait', () => {
			expect(refused({ kind: 'run', ref: 'f', inputs: [], wait: false, timeout: '5m' })).toContain('--wait');
		});

		it('refuses a bad project', () => {
			expect(refused({ kind: 'run', ref: 'f', inputs: [], wait: false, project: 'a b' })).toContain('-p');
		});

		it('refuses a bad flow filter', () => {
			expect(refused({ kind: 'history', flow: 'a b' })).toContain('--flow');
		});

		it.each(['zsh', 'SH', '', 'sh;ls'])('refuses shell %j', shell => {
			expect(refused({ kind: 'status' }, { shell })).toContain('--shell');
		});

		it.each(['-x', '', 'a b', 'a;b', '$x'])('refuses machine reference %j', machine => {
			expect(refused({ kind: 'status' }, { machine })).toContain('machine reference');
		});

		it('refuses a command above 2048 characters', () => {
			const inputs = Array.from({ length: 40 }, (_, index) => `k${index}=${'v'.repeat(60)}`);
			expect(refused({ kind: 'run', ref: 'f', inputs, wait: false })).toContain('2048');
		});
	});
});
