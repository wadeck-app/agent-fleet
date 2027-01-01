import { once } from 'node:events';
import { describe, expect, it } from 'vitest';

import { DefaultProcessLauncher } from './DefaultProcessLauncher';

describe('DefaultProcessLauncher.killRunning', () => {
	it('ends a process another instance started', async () => {
		const child = new DefaultProcessLauncher().spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
			stdio: 'ignore',
			windowsHide: true,
		});
		const exited = once(child, 'exit');

		DefaultProcessLauncher.killRunning();

		await exited;
		expect(child.exitCode === 0).toBe(false);
	});
});
