import { Command } from 'commander';

import { type ProcessResult, type ProcessRunner, ProgramNotFoundError } from '#cli/commands/NodeProcessRunner.js';
import type { RequestTransportName } from '../config/FlowConfig.js';
import { registerRemoteCommand } from './RemoteCommand.js';

const result = (overrides: Record<string, unknown> = {}) => ({
	type: 'result',
	code: 'ok',
	message: 'done',
	exitCode: 0,
	stdout: 'remote out\n',
	stderr: '',
	timedOut: false,
	truncated: false,
	...overrides,
});
const refusal = (type: string, code: string, extra: Record<string, unknown> = {}) => ({
	type,
	code,
	message: 'the message',
	exitCode: null,
	stdout: '',
	stderr: '',
	timedOut: false,
	truncated: false,
	...extra,
});

class FakeRunner implements ProcessRunner {
	calls: { program: string; args: string[] }[] = [];
	constructor(private readonly answer: ProcessResult | Error) {}
	async run(program: string, args: string[]): Promise<ProcessResult> {
		this.calls.push({ program, args });
		if (this.answer instanceof Error) {
			throw this.answer;
		}
		return this.answer;
	}
}
const answering = (document: unknown, exitCode = 0) =>
	new FakeRunner({ exitCode, stdout: JSON.stringify(document), stderr: '' });

describe('RemoteCommand', () => {
	let out: string;
	let err: string;
	let exits: number[];

	let transport: RequestTransportName;

	const invoke = async (runner: ProcessRunner, ...args: string[]): Promise<void> => {
		const program = new Command();
		program.exitOverride();
		registerRemoteCommand(
			program,
			runner,
			{ stdout: text => void (out += text), stderr: text => void (err += text) },
			code => void exits.push(code),
			() => transport
		);
		await program.parseAsync(['node', 'test', 'remote', ...args]);
	};

	beforeEach(() => {
		out = '';
		err = '';
		exits = [];
		transport = 'distribute';
	});

	it('with the local transport, fails with the fix and spawns nothing', async () => {
		transport = 'local';
		const runner = answering(result());
		await invoke(runner, 'mac-m2', 'status');
		expect(runner.calls).toEqual([]);
		expect(err).toContain('requests.transport: distribute');
		expect(exits).toEqual([1]);
	});

	it('manifest prints one JSON document on stdout, spawns nothing and says on stderr that the image build entry is left out', async () => {
		const runner = answering(result());
		await invoke(runner, 'manifest');
		expect(runner.calls).toEqual([]);
		const manifest = JSON.parse(out) as { v: number; entries: { id: string }[] };
		expect(manifest.v).toBe(1);
		expect(manifest.entries.map(entry => entry.id)).not.toContain('sandbox-image-build');
		expect(err).toContain('sandbox image build entry is NOT in this manifest');
		expect(exits).toEqual([]);
	});

	it('manifest --project adds the exact image build entry and stays silent on stderr', async () => {
		await invoke(answering(result()), 'manifest', '--project', 'todo');
		const manifest = JSON.parse(out) as { entries: { id: string; text: string }[] };
		expect(manifest.entries.find(entry => entry.id === 'sandbox-image-build')?.text).toContain('-p todo');
		expect(err).toBe('');
	});

	it('manifest --project with a bad name exits 2 and prints no manifest', async () => {
		await invoke(answering(result()), 'manifest', '--project', 'to do');
		expect(out).toBe('');
		expect(err).toContain('--project');
		expect(exits).toEqual([2]);
	});

	it('a machine without a command exits 2 with the grammar hint instead of a commander error', async () => {
		await invoke(answering(result()), 'box');
		expect(err).toContain('Missing command after "box"');
		expect(exits).toEqual([2]);
	});

	it('prints the remote stdout and exits 0 on success, sending exactly the built command', async () => {
		const runner = answering(result());
		await invoke(runner, 'box', '--shell', 'sh', 'history', '-n', '20', '--offset', '0');
		expect(runner.calls).toEqual([
			{
				program: 'machine',
				args: ['run', 'box', '--shell', 'sh', '--json', '--', 'flow history --json -n 20 --offset 0'],
			},
		]);
		expect(out).toBe('remote out\n');
		expect(exits).toEqual([]);
	});

	it('reads the options of run (-i, -p, --wait, --timeout) as options of the remote command', async () => {
		const runner = answering(result());
		await invoke(runner, 'box', 'run', 'f@1.2.3', '-i', 'a=1', '-p', 'proj', '--wait', '--timeout', '5m');
		expect(runner.calls[0].args.at(-1)).toBe('flow run f@1.2.3 -i a=1 -p proj --wait --timeout 5m --json');
	});

	it('accepts --json after the command and prints the machine document through', async () => {
		const runner = answering(result());
		await invoke(runner, 'box', 'status', '--json');
		expect(JSON.parse(out)).toMatchObject({ type: 'result', stdout: 'remote out\n' });
		expect(err).toBe('');
		expect(exits).toEqual([]);
	});

	it('prints stdout, stderr and exits with the remote code on a non-zero exit', async () => {
		await invoke(answering(result({ exitCode: 7, stdout: 'partial', stderr: 'boom' }), 7), 'box', 'status');
		expect(out).toBe('partial');
		expect(err).toContain('boom');
		expect(err).toContain('exited with code 7');
		expect(exits).toEqual([7]);
	});

	it('is loud about truncation and names the paged form for history', async () => {
		await invoke(answering(result({ truncated: true, exitCode: null })), 'box', 'history');
		expect(err).toContain('cut at 1 MiB');
		expect(err).toContain('flow remote box history -n 20 --offset 0');
		expect(exits).toEqual([1]);
	});

	it('names a filter for the truncation of show and a generic remedy otherwise', async () => {
		await invoke(answering(result({ truncated: true, exitCode: null })), 'box', 'show', 'f');
		expect(err).toContain('history --flow <name>');
		err = '';
		await invoke(answering(result({ truncated: true, exitCode: null })), 'box', 'status');
		expect(err).toContain('on the target itself');
		err = '';
		await invoke(answering(result({ truncated: true, exitCode: null })), 'box', 'versions', 'f');
		await invoke(answering(result({ truncated: true, exitCode: null })), 'box', 'run', 'f');
		expect(exits).toEqual([1, 1, 1, 1]);
	});

	it('reports a time out', async () => {
		await invoke(
			answering(result({ timedOut: true, exitCode: null, code: 'timeout', message: 'stopped at 60 s' })),
			'box',
			'status'
		);
		expect(err).toContain('timeout (timeout): stopped at 60 s');
		expect(exits).toEqual([1]);
	});

	it('prints message, reason and the way forward for a refusal, exit 1', async () => {
		await invoke(
			answering(refusal('refused', 'refused:not-allowed', { reason: 'not-listed' }), 255),
			'box',
			'versions',
			'f'
		);
		expect(err).toContain('refused (refused:not-allowed): the message');
		expect(err).toContain('reason: not-listed');
		expect(err).toContain('allow this exact text, then rerun: flow versions f');
		expect(exits).toEqual([1]);
	});

	it('prints a refusal other than not-allowed without the rerun advice', async () => {
		await invoke(answering(refusal('refused', 'denied')), 'box', 'status');
		expect(err).toContain('refused (denied)');
		expect(err).not.toContain('rerun');
		expect(exits).toEqual([1]);
	});

	it('prints an error of machine with exit 1, and a usage error of machine with exit 2', async () => {
		await invoke(answering(refusal('error', 'unreachable'), 255), 'box', 'status');
		await invoke(answering(refusal('error', 'usage'), 2), 'box', 'status');
		expect(err).toContain('error (unreachable): the message');
		expect(exits).toEqual([1, 2]);
	});

	it('fails loudly with the raw text for an unknown code', async () => {
		const runner = answering(result({ code: 'brand-new' }));
		await invoke(runner, 'box', 'status');
		expect(err).toContain('unknown code "brand-new"');
		expect(err).toContain('raw stdout: ');
		expect(exits).toEqual([1]);
	});

	it('fails loudly with raw stdout and stderr when the answer is not JSON', async () => {
		await invoke(new FakeRunner({ exitCode: 3, stdout: 'garbage', stderr: 'machine crashed' }), 'box', 'status');
		expect(err).toContain('not a JSON document');
		expect(err).toContain('"garbage"');
		expect(err).toContain('"machine crashed"');
		expect(err).toContain('machine exit code: 3');
		expect(exits).toEqual([1]);
	});

	it('suggests checking the installation when machine printed nothing', async () => {
		await invoke(new FakeRunner({ exitCode: null, stdout: '', stderr: '' }), 'box', 'status');
		expect(err).toContain('machine --version');
		expect(err).toContain('killed by a signal');
		expect(exits).toEqual([1]);
	});

	it('says how to install and check machine when it is not on PATH', async () => {
		await invoke(new FakeRunner(new ProgramNotFoundError('machine')), 'box', 'status');
		expect(err).toContain('not found on PATH');
		expect(err).toContain('install.md');
		expect(err).toContain('machine --version');
		expect(exits).toEqual([1]);
	});

	it('rethrows an unexpected runner failure', async () => {
		await expect(invoke(new FakeRunner(new Error('disk on fire')), 'box', 'status')).rejects.toThrow(
			'disk on fire'
		);
	});

	it('exits 2 without spawning when a value is invalid', async () => {
		const runner = answering(result());
		await invoke(runner, 'box', 'show', 'a;b');
		expect(runner.calls).toEqual([]);
		expect(err).toContain('"a;b" is not accepted');
		expect(exits).toEqual([2]);
	});

	it('exits 2 without spawning for an unsupported or malformed command', async () => {
		const runner = answering(result());
		await invoke(runner, 'box', 'stop');
		await invoke(runner, 'box', 'run');
		expect(runner.calls).toEqual([]);
		expect(err).toContain('does not support "stop"');
		expect(exits).toEqual([2, 2]);
	});
});
