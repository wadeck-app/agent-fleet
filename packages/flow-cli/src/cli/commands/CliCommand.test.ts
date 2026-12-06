import { Command } from 'commander';
import * as fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildCliCommand } from './CliCommand.js';

vi.mock('node:fs', async () => {
	const real = await vi.importActual<typeof import('node:fs')>('node:fs');
	return {
		...real,
		existsSync: vi.fn().mockImplementation(real.existsSync),
		statSync: vi.fn().mockImplementation(real.statSync),
		readFileSync: vi.fn().mockImplementation(real.readFileSync),
		unlinkSync: vi.fn().mockImplementation(real.unlinkSync),
	};
});

vi.mock('@wadeck-app/shared-cli/CliMetaCommands', () => ({
	cliVersionCommand: vi.fn().mockResolvedValue(undefined),
	cliUpdateCommand: vi.fn().mockResolvedValue(undefined),
	cliRollbackCommand: vi.fn().mockResolvedValue(undefined),
	cliLogsCommand: vi.fn().mockResolvedValue(undefined),
	warnUnknownArgs: vi.fn(),
}));

vi.mock('@wadeck-app/shared-cli/ChannelConfig', () => ({
	readChannelFromConfig: vi.fn().mockReturnValue('latest'),
}));

async function runCliArgs(args: string[]): Promise<void> {
	const program = new Command();
	program.exitOverride();
	program.addCommand(buildCliCommand());
	try {
		await program.parseAsync(['node', 'flow', 'cli', ...args]);
	} catch {
		// Expected: process.exit mock throws, or Commander exitOverride throws
	}
}

describe('cli version', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('calls cliVersionCommand with pkgName and channel', async () => {
		const { cliVersionCommand } = await import('@wadeck-app/shared-cli/CliMetaCommands');
		const { readChannelFromConfig } = await import('@wadeck-app/shared-cli/ChannelConfig');
		vi.mocked(readChannelFromConfig).mockReturnValue('edge');

		await runCliArgs(['version']);

		expect(cliVersionCommand).toHaveBeenCalledWith('@wadeck-app/flow-cli', expect.any(String), 'edge');
	});
});

describe('cli update --check', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('calls cliVersionCommand when --check is passed', async () => {
		const { cliVersionCommand } = await import('@wadeck-app/shared-cli/CliMetaCommands');
		await runCliArgs(['update', '--check']);
		expect(cliVersionCommand).toHaveBeenCalled();
	});

	it('reads update-log.txt when --log is passed', async () => {
		vi.mocked(fs.existsSync).mockReturnValue(true);
		vi.mocked(fs.readFileSync).mockReturnValue('log content\n');
		const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

		await runCliArgs(['update', '--log']);

		expect(stdoutSpy).toHaveBeenCalledWith('log content\n');
	});

	it('shows "No update log found" when log file is missing', async () => {
		vi.mocked(fs.existsSync).mockReturnValue(false);
		const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

		await runCliArgs(['update', '--log']);

		expect(stdoutSpy).toHaveBeenCalledWith('No update log found.\n');
	});
});

describe('cli rollback', () => {
	let exitSpy: ReturnType<typeof vi.spyOn>;
	let stderrSpy: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		exitSpy = vi.spyOn(process, 'exit').mockImplementation((_code?: string | number | null) => {
			throw new Error(`process.exit(${_code})`);
		}) as any;
		stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('delegates to cliRollbackCommand', async () => {
		const { cliRollbackCommand } = await import('@wadeck-app/shared-cli/CliMetaCommands');
		await runCliArgs(['rollback']);
		expect(cliRollbackCommand).toHaveBeenCalledWith('@wadeck-app/flow-cli', expect.any(String));
		expect(exitSpy).not.toHaveBeenCalled();
		expect(stderrSpy).not.toHaveBeenCalled();
	});
});

describe('cli self-check', () => {
	let exitSpy: ReturnType<typeof vi.spyOn>;

	beforeEach(async () => {
		const realFs = await vi.importActual<typeof import('node:fs')>('node:fs');
		vi.mocked(fs.existsSync).mockImplementation(realFs.existsSync);
		vi.mocked(fs.statSync).mockImplementation(realFs.statSync as typeof fs.statSync);
		vi.mocked(fs.readFileSync).mockImplementation(realFs.readFileSync);
		vi.mocked(fs.unlinkSync).mockImplementation(realFs.unlinkSync);

		exitSpy = vi.spyOn(process, 'exit').mockImplementation((_code?: string | number | null) => {
			throw new Error(`process.exit(${_code})`);
		}) as any;
	});

	afterEach(() => {
		delete process.env['CLI_SELF_CHECK_QUIET'];
		vi.restoreAllMocks();
	});

	it('runs all checks and does not call process.exit when all pass', async () => {
		await runCliArgs(['self-check']);
		expect(exitSpy).not.toHaveBeenCalled();
	});

	it('suppresses stderr output when CLI_SELF_CHECK_QUIET=1', async () => {
		process.env['CLI_SELF_CHECK_QUIET'] = '1';
		const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

		await runCliArgs(['self-check']);

		expect(stderrSpy).not.toHaveBeenCalled();
		expect(exitSpy).not.toHaveBeenCalled();
	});

	it('writes [ok] lines to stderr only (no duplicate output on stdout)', async () => {
		const stdoutLines: string[] = [];
		const stderrLines: string[] = [];
		vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
			stdoutLines.push(String(chunk));
			return true;
		});
		vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
			stderrLines.push(String(chunk));
			return true;
		});

		await runCliArgs(['self-check']);

		const stdoutHasOk = stdoutLines.some(l => l.includes('[ok]'));
		expect(stdoutHasOk).toBe(false);
		const stderrHasOk = stderrLines.some(l => l.includes('[ok]'));
		expect(stderrHasOk).toBe(true);
		expect(exitSpy).not.toHaveBeenCalled();
	});

	it('warns, without failing, about an old platform package installed on its own, with the uninstall command', async () => {
		const realFs = await vi.importActual<typeof import('node:fs')>('node:fs');
		// The leftover scan stats each candidate folder: report the linux-x64 one as present, everything else as the real file system says.
		vi.mocked(fs.statSync).mockImplementation(((target: fs.PathLike, options?: unknown) =>
			String(target).endsWith('flow-cli-linux-x64')
				? realFs.statSync(process.cwd())
				: (realFs.statSync as (p: fs.PathLike, o?: unknown) => fs.Stats)(
						target,
						options
					)) as typeof fs.statSync);
		const stderrLines: string[] = [];
		vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
			stderrLines.push(String(chunk));
			return true;
		});

		await runCliArgs(['self-check']);

		const warning = stderrLines.find(line => line.includes('[warn]'));
		expect(warning).toContain('npm uninstall -g @wadeck-app/flow-cli-linux-x64');
		expect(stderrLines.some(line => line.includes('[ok]') && line.includes('Platform package'))).toBe(true);
		expect(exitSpy).not.toHaveBeenCalled();
	});

	it('prints no warning when there is no old platform package', async () => {
		const stderrLines: string[] = [];
		vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
			stderrLines.push(String(chunk));
			return true;
		});

		await runCliArgs(['self-check']);

		expect(stderrLines.some(line => line.includes('[warn]'))).toBe(false);
	});
});

const sendMock = vi.fn();
vi.mock('@wadeck-app/singleton-daemon-kit', async () => {
	const real = await vi.importActual<typeof import('@wadeck-app/singleton-daemon-kit')>(
		'@wadeck-app/singleton-daemon-kit'
	);
	return { ...real, createDaemonClient: vi.fn(() => ({ send: sendMock })) };
});

describe('cli update --drain / --cancel-drain', () => {
	beforeEach(() => {
		sendMock.mockReset();
		vi.mocked(fs.existsSync).mockReturnValue(true);
	});
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('--cancel-drain tells the daemon to stop draining and does not run the updater', async () => {
		sendMock.mockResolvedValue({ draining: false });
		const { cliUpdateCommand } = await import('@wadeck-app/shared-cli/CliMetaCommands');
		vi.mocked(cliUpdateCommand).mockClear();

		await runCliArgs(['update', '--cancel-drain']);

		expect(sendMock).toHaveBeenCalledWith('setDraining', { draining: false });
		expect(cliUpdateCommand).not.toHaveBeenCalled();
	});

	it('--drain tells the daemon to start draining, then runs the updater', async () => {
		sendMock.mockResolvedValue({ draining: true });
		const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
		const { cliUpdateCommand } = await import('@wadeck-app/shared-cli/CliMetaCommands');
		vi.mocked(cliUpdateCommand).mockClear();

		await runCliArgs(['update', '--drain']);

		expect(sendMock).toHaveBeenCalledWith('setDraining', { draining: true });
		expect(cliUpdateCommand).toHaveBeenCalledTimes(1);
		const written = stdoutSpy.mock.calls.map(c => String(c[0])).join('');
		expect(written).toContain('--cancel-drain');
	});

	it('--allow-blocked is handed to the shared updater as rawArgs, and is absent without the flag', async () => {
		vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
		const { cliUpdateCommand } = await import('@wadeck-app/shared-cli/CliMetaCommands');
		vi.mocked(cliUpdateCommand).mockClear();

		await runCliArgs(['update', '--allow-blocked']);
		await runCliArgs(['update']);

		expect(vi.mocked(cliUpdateCommand).mock.calls[0]?.[2]).toEqual({ rawArgs: ['--allow-blocked'] });
		expect(vi.mocked(cliUpdateCommand).mock.calls[1]?.[2]).toEqual({ rawArgs: [] });
	});

	it('--drain still runs the updater when no daemon is running, since there is nothing to drain', async () => {
		const { DaemonNotRunningError } = await import('@wadeck-app/singleton-daemon-kit');
		sendMock.mockRejectedValue(new DaemonNotRunningError('no daemon'));
		vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
		const { cliUpdateCommand } = await import('@wadeck-app/shared-cli/CliMetaCommands');
		vi.mocked(cliUpdateCommand).mockClear();

		await runCliArgs(['update', '--drain']);

		expect(cliUpdateCommand).toHaveBeenCalledTimes(1);
	});

	it('--drain does NOT update directly when the daemon only timed out: reports it and exits non-zero', async () => {
		const { DaemonNotRunningError } = await import('@wadeck-app/singleton-daemon-kit');
		sendMock.mockRejectedValue(
			new DaemonNotRunningError('Daemon is not running (connection failed: HTTP timeout after 5s)')
		);
		vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
		const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
		const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
			throw new Error('process.exit called');
		});
		const { cliUpdateCommand } = await import('@wadeck-app/shared-cli/CliMetaCommands');
		vi.mocked(cliUpdateCommand).mockClear();

		// runCliArgs swallows the throw of the process.exit mock.
		await runCliArgs(['update', '--drain']);

		expect(exitSpy).toHaveBeenCalledWith(1);
		expect(cliUpdateCommand).not.toHaveBeenCalled();
		const err = stderrSpy.mock.calls.map(c => String(c[0])).join('');
		expect(err).toContain('did not answer within 5 s');
		expect(err).not.toContain('updating directly');
	});

	it('--drain treats a daemon that is closing (EPIPE) as not running, like a missing one', async () => {
		sendMock.mockRejectedValue(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
		const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
		const { cliUpdateCommand } = await import('@wadeck-app/shared-cli/CliMetaCommands');
		vi.mocked(cliUpdateCommand).mockClear();

		await runCliArgs(['update', '--drain']);

		expect(cliUpdateCommand).toHaveBeenCalledTimes(1);
		expect(stdoutSpy.mock.calls.map(c => String(c[0])).join('')).toContain('No daemon is running');
	});
});
