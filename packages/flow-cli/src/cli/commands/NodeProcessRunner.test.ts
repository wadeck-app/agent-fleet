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

	it('passes the stdin text to the program', async () => {
		const script = 'process.stdin.pipe(process.stdout)';
		// 'linux' = no cmd.exe, whose metacharacter check would refuse the parentheses of the script.
		const result = await new NodeProcessRunner('linux').run(process.execPath, ['-e', script], { stdin: 'hello {"a":1}' });
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toBe('hello {"a":1}');
	});

	// Only the whole word `<@name>` (the alias of a replicated command) is let through, quoted; anything around or inside it is still refused.
	it.each(['<@flow>&x', '<@flow>>', '<@fl ow>', '<@>', 'x<@flow>', '<@flow>|y'])('still refuses %j on Windows', async argument => {
		await expect(new NodeProcessRunner('win32').run(process.execPath, [argument])).rejects.toThrow(/cmd\.exe interprets/);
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
