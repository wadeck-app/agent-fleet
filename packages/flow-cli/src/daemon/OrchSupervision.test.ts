import { describe, expect, it } from 'vitest';

import type { CommandResult } from './MacOrchDaemonJob';
import { detectOrchSupervision } from './OrchSupervision';

const answer =
	(code: number | null, stdout = '', stderr = ''): (() => Promise<CommandResult>) =>
	() =>
		Promise.resolve({ code, stdout, stderr });

describe('detectOrchSupervision', () => {
	it('is supervised by an enabled job with restartOnExit', async () => {
		const found = await detectOrchSupervision(answer(0, '{"id":"flow-daemon","enabled":true,"restartOnExit":true}'));
		expect(found?.jobId).toBe('flow-daemon');
		expect(found?.keepDownCommand).toContain('orch kill flow-daemon');
	});

	it.each([
		['orch is not installed', answer(null, '', 'spawn orch ENOENT')],
		['the job does not exist', answer(3)],
		['the orchestrator daemon is down', answer(2)],
		['the job is turned off', answer(0, '{"enabled":false,"restartOnExit":true}')],
		['the job has no restartOnExit', answer(0, '{"enabled":true}')],
	])('is not supervised when %s', async (_label, run) => {
		expect(await detectOrchSupervision(run)).toBeNull();
	});

	it('reports an unexpected orch failure instead of guessing', async () => {
		await expect(detectOrchSupervision(answer(1, '', 'boom'))).rejects.toThrow(/failed \(exit 1\): boom/);
		await expect(detectOrchSupervision(answer(0, 'not json'))).rejects.toThrow(/not JSON/);
	});
});
