import { NodeProcessRunner, ProgramNotFoundError } from './NodeProcessRunner';

describe('NodeProcessRunner', () => {
	it('runs a program and collects its output', async () => {
		const result = await new NodeProcessRunner().run(process.execPath, ['--version']);
		expect(result.exitCode).toBe(0);
		expect(result.stdout.trim()).toBe(process.version);
	});

	it('rejects with ProgramNotFoundError for a program that does not exist', async () => {
		await expect(new NodeProcessRunner().run('flow-remote-test-no-such-program', ['x'])).rejects.toBeInstanceOf(
			ProgramNotFoundError
		);
	});

	it.each(['a"b', 'a%PATH%', 'a&b', 'a|b', 'a^b', 'a<b', 'a>b', 'a(b', 'a!b', 'a\nb'])(
		'refuses to hand %j to cmd.exe on Windows',
		async argument => {
			await expect(new NodeProcessRunner('win32').run(process.execPath, [argument])).rejects.toThrow(
				/cmd\.exe interprets/
			);
		}
	);
});
