import { formatOrigin } from '@wadeck-app/project-sdk';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RECOVERED_RUN_HINT } from '../view/OutcomeHints.js';
import {
	DEFAULT_TAIL_CHARS,
	ExecutionLookupError,
	renderExecutionDetail,
	resolveExecution,
	tailText,
} from './ExecutionDetail.js';

const FIXTURE_DIR = path.resolve(__dirname, '../testing/fixtures/executions');

describe('ExecutionDetail', () => {
	let tmpDir: string;

	beforeEach(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'exec-detail-'));
	});

	afterEach(() => {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	});

	const writeExec = (id: string, body: unknown): string => {
		const file = path.join(tmpDir, `${id}.json`);
		fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
		return file;
	};
	const minimal = (id: string, status = 'completed') => ({
		executionId: id,
		flowFile: 'f.yml',
		flowId: 'f',
		status,
		startedAt: '2026-10-04T14:00:00.000Z',
		completedAt: status === 'running' ? null : '2026-10-04T14:00:05.000Z',
		steps: {
			a: { status: 'completed', startedAt: '2026-10-04T14:00:00.000Z', completedAt: '2026-10-04T14:00:01.000Z' },
		},
	});

	describe('resolveExecution', () => {
		it('resolves an exact id', () => {
			writeExec('abcd1234', minimal('abcd1234'));
			expect(resolveExecution(tmpDir, 'abcd1234').record.executionId).toBe('abcd1234');
		});

		it('resolves a unique prefix', () => {
			writeExec('abcd1234', minimal('abcd1234'));
			writeExec('zzzz9999', minimal('zzzz9999'));
			expect(resolveExecution(tmpDir, 'abc').record.executionId).toBe('abcd1234');
		});

		it('prefers an exact id over longer ids sharing the prefix', () => {
			writeExec('abcd', minimal('abcd'));
			writeExec('abcd1234', minimal('abcd1234'));
			expect(resolveExecution(tmpDir, 'abcd').record.executionId).toBe('abcd');
		});

		it('lists candidates when the prefix is ambiguous', () => {
			writeExec('abcd1234', minimal('abcd1234'));
			writeExec('abce5678', minimal('abce5678'));
			expect(() => resolveExecution(tmpDir, 'abc')).toThrow(/Ambiguous.*abcd1234, abce5678.*longer prefix/);
		});

		it('fails on an unknown id and names the directory', () => {
			expect(() => resolveExecution(tmpDir, 'nope')).toThrow(new RegExp(`No execution matches 'nope' in .*`));
		});

		it('fails when the executions directory does not exist', () => {
			expect(() => resolveExecution(path.join(tmpDir, 'missing'), 'abc')).toThrow(ExecutionLookupError);
		});

		it('rejects ids with path separators or uppercase', () => {
			expect(() => resolveExecution(tmpDir, '../x')).toThrow(/not a valid execution id/);
			expect(() => resolveExecution(tmpDir, 'ABC')).toThrow(/not a valid execution id/);
		});

		it('names the file when the JSON is corrupt', () => {
			const file = writeExec('bad00000', '{ not json');
			expect(() => resolveExecution(tmpDir, 'bad00000')).toThrow(new RegExp(file.replace(/[\\/.]/g, '.')));
		});

		it('rejects JSON that is not an execution record', () => {
			writeExec('bad00001', '{"foo":1}');
			expect(() => resolveExecution(tmpDir, 'bad00001')).toThrow(/not a valid execution record/);
		});
	});

	describe('error kinds', () => {
		const kindOf = (fn: () => unknown): string => {
			try {
				fn();
			} catch (err) {
				if (err instanceof ExecutionLookupError) return err.kind;
				throw err;
			}
			throw new Error('expected ExecutionLookupError');
		};

		it('classifies every failure so callers never parse messages', () => {
			writeExec('abcd1234', minimal('abcd1234'));
			writeExec('abce5678', minimal('abce5678'));
			writeExec('bad00000', '{ not json');
			writeExec('bad00001', '{"foo":1}');
			expect(kindOf(() => resolveExecution(tmpDir, '../x'))).toBe('invalid-id');
			expect(kindOf(() => resolveExecution(tmpDir, 'nope'))).toBe('not-found');
			expect(kindOf(() => resolveExecution(tmpDir, 'abc'))).toBe('ambiguous');
			expect(kindOf(() => resolveExecution(tmpDir, 'bad00000'))).toBe('corrupt');
			expect(kindOf(() => resolveExecution(tmpDir, 'bad00001'))).toBe('invalid-record');
		});
	});

	describe('constants', () => {
		it('exposes a default tail of 2000 characters', () => {
			expect(DEFAULT_TAIL_CHARS).toBe(2000);
		});
	});

	describe('tailText', () => {
		it('returns short text unchanged', () => {
			expect(tailText('abc', 10, '/p.json')).toBe('abc');
		});

		it('keeps the end and reports the dropped count and path', () => {
			const out = tailText('0123456789', 4, '/p.json');
			expect(out).toBe('(6 more chars, see /p.json) ...6789');
		});
	});

	describe('renderExecutionDetail', () => {
		const fixture = () => resolveExecution(FIXTURE_DIR, 'f41lc0de');

		it('labels a lastError on a completed run as recovered and shows attempts with the total time', () => {
			const record = minimal('retry000');
			Object.assign(record, { lastError: 'Script exited with code 1' });
			Object.assign(record.steps.a, { attempts: 3, priorAttemptsMs: 290000 });
			writeExec('retry000', record);
			const out = renderExecutionDetail(resolveExecution(tmpDir, 'retry000'), { tail: 10, full: false });
			expect(out).toContain('Last error (recovered, run completed): Script exited with code 1');
			expect(out).not.toMatch(/^Error:/m);
			// The same sentence as the web UI tooltip, right under the line it explains
			expect(out).toContain(
				`Last error (recovered, run completed): Script exited with code 1\n           ${RECOVERED_RUN_HINT}\n`
			);
			expect(out).toContain('a  [completed]  1.0s  attempts: 3 (total 4m51s)');
		});

		// The worker cut the step's stdout to fit the daemon's message limit: the reader must not take what is left for everything.
		it('flags a step whose diagnostics the worker truncated, with the bytes dropped and the fields', () => {
			const record = minimal('cut00000');
			Object.assign(record.steps.a, {
				frameTruncated: [
					{ field: 'output.stdout', originalBytes: 1370000, keptBytes: 1000000 },
					{ field: 'io.stderr', originalBytes: 500, keptBytes: 100 },
				],
			});
			writeExec('cut00000', record);

			const out = renderExecutionDetail(resolveExecution(tmpDir, 'cut00000'), { tail: 10, full: false });

			expect(out).toContain('diagnostics truncated (370400 bytes dropped): output.stdout, io.stderr');
		});

		it('shows the profile and the enforced requirements of the run, and of a step that differs', () => {
			const record = minimal('prof0000');
			Object.assign(record, {
				requirements: {
					run: ['env=clean', 'fs=confined'],
					steps: { a: ['env=clean', 'fs=confined', 'ports=private'] },
					profiles: { run: 'agent', steps: { a: 'untrusted-code' } },
				},
			});
			writeExec('prof0000', record);

			const out = renderExecutionDetail(resolveExecution(tmpDir, 'prof0000'), { tail: 10, full: false });

			expect(out).toContain('Profile:   agent\nRequires:  env=clean, fs=confined\n');
			expect(out).toContain(
				'      profile: untrusted-code\n      requires: env=clean, fs=confined, ports=private'
			);
		});

		it('prints no requirement line for a record without requirements', () => {
			writeExec('noreq000', minimal('noreq000'));

			const out = renderExecutionDetail(resolveExecution(tmpDir, 'noreq000'), { tail: 10, full: false });

			expect(out).not.toMatch(/Profile:|Requires:|requires:/);
		});

		it('prints nothing about truncation for a step that was not cut', () => {
			writeExec('nocut000', minimal('nocut000'));

			const out = renderExecutionDetail(resolveExecution(tmpDir, 'nocut000'), { tail: 10, full: false });

			expect(out).not.toContain('truncated');
		});

		it('prints the recorded inputs and outputs of a step only with --io, and says so for an older record', () => {
			const record = minimal('iorecord');
			Object.assign(record.steps.a, {
				io: {
					inputs: { 'inputs.task': { text: 'fix it', truncated: false, chars: 6 } },
					outputs: { plan: { text: 'one', truncated: false, chars: 3 } },
					truncated: false,
					storedChars: 20,
				},
			});
			writeExec('iorecord', record);
			const resolved = resolveExecution(tmpDir, 'iorecord');

			const without = renderExecutionDetail(resolved, { tail: 10, full: false });
			const withIo = renderExecutionDetail(resolved, { tail: 10, full: false, io: true });

			expect(without).not.toContain('inputs.task');
			expect(withIo).toContain('inputs.task: fix it');
			expect(withIo).toContain('plan: one');

			writeExec('oldrecord', minimal('oldrecord'));
			const old = renderExecutionDetail(resolveExecution(tmpDir, 'oldrecord'), {
				tail: 10,
				full: false,
				io: true,
			});
			expect(old).toContain('not recorded for this run');
		});

		it('lists sub-step relaunches under the step with the first feedback line', () => {
			const record = minimal('relaunch');
			Object.assign(record.steps.a, {
				attempts: 2,
				relaunches: [
					{ at: '2026-10-04T14:00:02.000Z', feedback: '\ngate_ui failed: 2 tests red\nmore detail' },
				],
			});
			writeExec('relaunch', record);
			const out = renderExecutionDetail(resolveExecution(tmpDir, 'relaunch'), { tail: 10, full: false });
			expect(out).toContain('relaunch 1 (sub-step failed) 2026-10-04 14:00:02 UTC: gate_ui failed: 2 tests red');
			expect(out).not.toContain('more detail');
		});

		it('labels the Started and Completed times as UTC', () => {
			writeExec('utc', minimal('utc'));
			const out = renderExecutionDetail(resolveExecution(tmpDir, 'utc'), { tail: 10, full: false });
			expect(out).toContain('Started:   2026-10-04 14:00:00 UTC');
			expect(out).toContain('Completed: 2026-10-04 14:00:05 UTC');
		});

		it('shows why a step was not run', () => {
			const record = minimal('skipped');
			Object.assign(record.steps.a, { skippedReason: "not run: sub-step 'x' it depends on did not succeed" });
			writeExec('skipped', record);
			const out = renderExecutionDetail(resolveExecution(tmpDir, 'skipped'), { tail: 10, full: false });
			expect(out).toContain("skipped: not run: sub-step 'x' it depends on did not succeed");
		});

		it('shows status, duration, error, model and cost per step', () => {
			const out = renderExecutionDetail(fixture(), { tail: 2000, full: false });
			expect(out).toContain('Execution: f41lc0de');
			expect(out).toContain('announce  [completed]  39ms');
			expect(out).toContain('classify  [completed]  4.5s  model: claude-haiku-4-5');
			expect(out).toContain('cost: $0.0123 (120 in / 40 out tokens, 4496ms)');
			expect(out).toContain('validate_type  [failed]');
			expect(out).toContain('error: Script exited with code 1');
			expect(out).toContain('set_type  [pending]  -');
			expect(out).toContain('Total cost: $0.0123');
		});

		it('prints the attempts of a step and totals the step cost, not the cumulative session values', () => {
			const record = {
				...minimal('attempts1'),
				steps: {
					ask: {
						status: 'completed',
						startedAt: '2026-10-26T10:00:00.000Z',
						completedAt: '2026-10-26T10:01:00.000Z',
						attempts: 2,
						meta: {
							model: 'haiku',
							session_id: 's1',
							session_file: '',
							ttft_ms: 5,
							duration_ms: 900,
							cost: {
								input_tokens: 4,
								output_tokens: 8,
								cache_read_tokens: 45902,
								cache_write_tokens: 56214,
								usd: 0.00749017,
							},
						},
						attemptLog: [
							{
								n: 1,
								origin: 'first',
								startedAt: '2026-10-26T10:00:00.000Z',
								endedAt: '2026-10-26T10:00:30.000Z',
								durationMs: 30000,
								outcome: 'completed',
								endReason: 'completed',
								provider: 'claude',
								sessionId: 's1',
								usd: 0.00637995,
							},
							{
								n: 2,
								origin: 'relaunch',
								startedAt: '2026-10-26T10:00:30.000Z',
								endedAt: '2026-10-26T10:01:00.000Z',
								durationMs: 30000,
								outcome: 'completed',
								endReason: 'completed',
								provider: 'claude',
								sessionId: 's1',
								usd: 0.00749017,
							},
						],
					},
				},
			};
			writeExec('attempts1', record);
			const out = renderExecutionDetail(resolveExecution(tmpDir, 'attempts1'), { tail: 10, full: false });
			expect(out).toContain('      attempt 1  first');
			expect(out).toContain('      attempt 2  relaunch  30.0s  $0.0011');
			expect(out).toContain('      cost: $0.0075 over 2 attempts');
			expect(out).toContain('  Total cost: $0.0075');
		});

		it('prints only the tail of failed-step output with a marker', () => {
			const out = renderExecutionDetail(fixture(), { tail: 21, full: false });
			expect(out).toContain('END-OF-STDOUT');
			expect(out).not.toContain('START-OF-STDOUT');
			expect(out).toMatch(/\(\d+ more chars, see .*f41lc0de\.json\)/);
			// short stderr is not truncated
			expect(out).toContain('boom: type is invalid');
		});

		it('--full prints the complete output without marker', () => {
			const out = renderExecutionDetail(fixture(), { tail: 5, full: true });
			expect(out).toContain('START-OF-STDOUT');
			expect(out).not.toContain('more chars');
		});

		it('does not print stdout of completed steps', () => {
			const resolved = fixture();
			resolved.record.steps.announce.stdout = 'SHOULD-NOT-APPEAR';
			expect(renderExecutionDetail(resolved, { tail: 2000, full: false })).not.toContain('SHOULD-NOT-APPEAR');
		});

		it('flags a running execution as a snapshot', () => {
			writeExec('run00000', minimal('run00000', 'running'));
			const out = renderExecutionDetail(resolveExecution(tmpDir, 'run00000'), { tail: 10, full: false });
			expect(out).toContain('still running');
			expect(out).toContain('Duration:  running');
		});
	});
});

describe('renderExecutionDetail version line', () => {
	const base = {
		executionId: 'abcd1234',
		flowFile: 'f.yml',
		flowId: 'f',
		status: 'completed' as const,
		currentSteps: [],
		startedAt: '2026-10-04T14:00:00.000Z',
		completedAt: '2026-10-04T14:00:05.000Z',
		steps: {},
	};
	const options = { tail: DEFAULT_TAIL_CHARS, full: false };

	it('prints the version, how it was chosen and the definition hash', () => {
		const text = renderExecutionDetail(
			{
				record: {
					...base,
					flowVersion: '2.0.0',
					definitionHash: 'b'.repeat(64),
					definitionSnapshot: 'f/2.0.0-bbbbbbbbbbbb.yml',
					versionChoice: 'latest',
				},
				filePath: '/e/abcd1234.json',
			},
			options
		);
		expect(text).toContain('Version:   2.0.0 (latest at run start, definition bbbbbbbbbbbb)');
	});

	it('says the version was not recorded for an old record', () => {
		const text = renderExecutionDetail({ record: base, filePath: '/e/abcd1234.json' }, options);
		expect(text).toContain('Version:   not recorded');
	});
});

describe('renderExecutionDetail waves', () => {
	const record = {
		executionId: 'abcd1234',
		flowFile: 'f.yml',
		flowId: 'f',
		status: 'completed' as const,
		currentSteps: [],
		startedAt: '2026-10-04T14:00:00.000Z',
		completedAt: '2026-10-04T14:00:05.000Z',
		steps: {
			impl: { status: 'completed' as const },
			check: { status: 'completed' as const, wave: 1 },
			late: {
				status: 'completed' as const,
				wave: 2,
				skippedReason: 'not run: wave 1 failed, wave 2 was not started',
			},
		},
	};

	it('prints the wave of each sub-step next to its status, with the skip reason of a later wave', () => {
		const lines = renderExecutionDetail(
			{ record, filePath: '/e/abcd1234.json' },
			{ tail: DEFAULT_TAIL_CHARS, full: false }
		).split('\n');
		expect(lines.find(l => l.startsWith('  impl '))).not.toContain('wave');
		expect(lines.find(l => l.startsWith('  check '))).toContain('wave: 1');
		expect(lines.find(l => l.startsWith('  late '))).toContain('wave: 2');
		expect(lines).toContain('      skipped: not run: wave 1 failed, wave 2 was not started');
	});
});

describe('ExecutionDetail origin line', () => {
	const baseRecord = {
		executionId: 'orig0001',
		flowFile: 'f.yml',
		flowId: 'f',
		status: 'completed',
		currentSteps: [],
		startedAt: '2026-10-04T14:00:00.000Z',
		completedAt: '2026-10-04T14:00:05.000Z',
		steps: {},
	};
	let dir: string;

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exec-origin-'));
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	const render = (record: unknown): string => {
		fs.writeFileSync(path.join(dir, 'orig0001.json'), JSON.stringify(record));
		return renderExecutionDetail(resolveExecution(dir, 'orig0001'), { tail: 10, full: false });
	};

	it('prints "Started from:" with the formatted origin when the record has one', () => {
		const origin = {
			tool: 'flow',
			at: '2026-10-04T14:00:00.000Z',
			projectId: 'abcd1234',
			projectName: 'beta',
			cwd: 'C:/work/beta',
		};
		expect(render({ ...baseRecord, origin })).toContain(`Started from: ${formatOrigin(origin)}`);
	});

	it('prints nothing about an origin for a record without one (older records)', () => {
		expect(render(baseRecord)).not.toContain('Started from');
	});

	it('prints "Workspace:" with the host directory when the record has one, nothing for an older record', () => {
		expect(render({ ...baseRecord, workspaceDir: '/pool/ws-1' })).toContain('Workspace: /pool/ws-1');
		expect(render(baseRecord)).not.toContain('Workspace:');
	});
});

describe('renderExecutionDetail skipped steps', () => {
	const record = {
		executionId: 'skip0001',
		flowFile: 'f.yml',
		flowId: 'f',
		status: 'completed' as const,
		currentSteps: [],
		startedAt: '2026-10-04T14:00:00.000Z',
		completedAt: '2026-10-04T14:00:05.000Z',
		steps: {
			ran: {
				status: 'completed' as const,
				startedAt: '2026-10-04T14:00:00.000Z',
				completedAt: '2026-10-04T14:00:01.000Z',
				attempts: 1,
			},
			byReason: { status: 'completed' as const, skippedReason: "when 'inputs.dev' was false" },
			legacy: { status: 'completed' as const, completedAt: '2026-10-04T14:00:05.000Z' },
		},
	};
	const lines = renderExecutionDetail(
		{ record, filePath: '/e/skip0001.json' },
		{ tail: DEFAULT_TAIL_CHARS, full: false }
	).split('\n');

	it('labels a skipped step [skipped] instead of [completed], and a step that ran keeps [completed]', () => {
		expect(lines.find(l => l.startsWith('  ran '))).toContain('[completed]');
		expect(lines.find(l => l.startsWith('  byReason '))).toContain('[skipped]');
		expect(lines.find(l => l.startsWith('  legacy '))).toContain('[skipped]');
	});

	it('prints the reason, and says so when a record written before reasons existed has none', () => {
		expect(lines).toContain("      skipped: when 'inputs.dev' was false");
		expect(lines).toContain('      skipped: did not run (no reason recorded)');
	});

	it('prints no attempts for a skipped step', () => {
		expect(lines.find(l => l.startsWith('  byReason '))).not.toContain('attempts');
	});
});

describe('renderExecutionDetail of a run waiting for a workspace', () => {
	const message =
		'Waiting for a free workspace: 2/2 slots are claimed by: abcd1234. Cancel it with: flow cancel wait0000';
	const record = {
		executionId: 'wait0000',
		flowFile: 'f.yml',
		flowId: 'f',
		status: 'queued' as const,
		currentSteps: [],
		startedAt: '2026-10-25T10:00:00.000Z',
		completedAt: null,
		steps: { a: { status: 'pending' as const } },
		workspaceWait: { since: '2026-10-25T10:00:00.000Z', message, run: {} },
	};

	it('says it waits for a workspace, since when and why, instead of a bare queued', () => {
		const out = renderExecutionDetail({ record, filePath: 'wait0000.json' }, { tail: 10, full: false });
		expect(out).toContain('Status:    waiting for workspace');
		expect(out).toContain('Waiting:   since 2026-10-25 10:00:00 UTC');
		expect(out).toContain(`Reason:    ${message}`);
		expect(out).toContain('has not started');
		expect(out).not.toContain('still queued');
	});

	it('keeps the plain queued wording for a queued run that does not wait', () => {
		const { workspaceWait: _removed, ...plain } = record;
		const out = renderExecutionDetail({ record: plain, filePath: 'f.json' }, { tail: 10, full: false });
		expect(out).toContain('Status:    queued');
		expect(out).toContain('still queued');
	});
});

describe('renderExecutionDetail of a step deferred by a worker that is not ready', () => {
	const deferral = {
		reason: 'sso-expired',
		message: 'The SSO session expired',
		phase: 'worker' as const,
		workerId: '1cf737c3',
		since: '2026-10-04T14:00:00.000Z',
		retryAfterSeconds: 30,
		maxWaitSeconds: 900,
	};
	const render = (stepPatch: Record<string, unknown>): string[] =>
		renderExecutionDetail(
			{
				record: {
					executionId: 'defer001',
					flowFile: 'f.yml',
					flowId: 'f',
					status: 'queued' as const,
					currentSteps: [],
					startedAt: '2026-10-04T14:00:00.000Z',
					completedAt: null,
					steps: { ask: { status: 'pending' as const, ...stepPatch } },
				},
				filePath: '/e/defer001.json',
			},
			{ tail: DEFAULT_TAIL_CHARS, full: false }
		).split('\n');

	it('prints why a pending step waits: worker, reason, message, retry and the end of the bounded wait', () => {
		expect(render({ deferral })).toContain(
			'      waiting (worker 1cf737c3 not ready: sso-expired -- The SSO session expired; retry in 30s; fails after 900s)'
		);
	});

	it('says the worker did not answer when the daemon timed out (ack, then answer)', () => {
		const ack = render({
			deferral: { ...deferral, phase: 'ack', reason: 'worker-unresponsive', message: 'no ack' },
		});
		const answer = render({
			deferral: { ...deferral, phase: 'answer', reason: 'no-answer', message: 'no answer' },
		});
		expect(ack).toContain(
			'      waiting (worker 1cf737c3 did not acknowledge the readiness question: worker-unresponsive -- no ack; retry in 30s; fails after 900s)'
		);
		expect(answer).toContain(
			'      waiting (worker 1cf737c3 did not answer the readiness question: no-answer -- no answer; retry in 30s; fails after 900s)'
		);
	});

	it('prints nothing for a step without a deferral, and for a step that is not pending any more', () => {
		expect(render({}).some(line => line.includes('waiting ('))).toBe(false);
		expect(
			render({ status: 'running', startedAt: '2026-10-04T14:00:01.000Z', deferral }).some(l =>
				l.includes('waiting (')
			)
		).toBe(false);
	});
});
