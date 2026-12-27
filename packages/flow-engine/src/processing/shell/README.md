# processing/shell

Resolves the executable for a script step's `shell:` kind (`bash`, `cmd`, `pwsh`). Moved here from `executor/shell`: it depends only on `../ProcessLauncher` and `../DefaultProcessLauncher`, and `OpenCodeWindowsShell` uses it too.

| File | Role |
| --- | --- |
| `ShellStrategy.ts` | Contract: `resolve(env)` returns the binary path or throws naming what was searched. No fallback to another shell. |
| `BashShellStrategy.ts`, `CmdShellStrategy.ts`, `PwshShellStrategy.ts` | One strategy per shell kind. |
| `LauncherShellLookup.ts` | `which` through the launcher when the step runs elsewhere (sandbox): no host probing. |
| `WindowsInstallPaths.ts` | Git Bash and Windows directory locations built from `ProgramFiles`, `ProgramFiles(x86)`, `SystemRoot`. A missing `SystemRoot` throws. |
| `WindowsBashEnvironment.ts`, `BashInvocation.ts` | Host Windows bash resolution and invocation building. |

Rules: no drive-letter literal (use `WindowsInstallPaths`); tests stub the environment with `vi.stubEnv`.
