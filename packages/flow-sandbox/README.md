# flow-sandbox

Shared sandbox layer over Docker Sandboxes (`sbx`). Private, not published, no dependency on queue packages. Plan: `.claude/plans/2026-10-25_docker-sandbox-worker.md` (milestone M1).

## Classes

| Class                             | Role                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `SandboxRuntime` (interface)      | create, exec (stdin/env/cwd/streaming/abort), stop, start, remove, list, copy, per-sandbox network rules and secrets      |
| `SbxCliRuntime`                   | the only class that builds `sbx` command lines; also implements `SbxIntrospection` (version, diagnose, policy, settings)  |
| `FakeSandboxRuntime`, `FakeClock` | in-memory runtime for later milestones: records calls, injects failures, idle stop simulated                              |
| `SbxPrerequisiteCheck`            | tool, pinned version, daemon, sign-in, policy initialized; reports network mode and ssh agent forwarding; changes nothing |
| `PathTranslator`                  | `C:\x` <-> `/c/x`, everything must stay inside the two mounts; warns on Windows paths in env or script text               |
| `SandboxOptionsParser`            | strict options (unknown key = error)                                                                                      |

Rules enforced by `SbxCliRuntime`: `shell:false`, hidden window, `MSYS_NO_PATHCONV=1`, explicit `--cpus`/`-m`, `--sandbox` on every rule and secret (no API for a global one), env through a private `--env-file`, secrets read by sbx from a command, version must equal `PINNED_SBX_VERSION` (`src/sbx/PinnedSbxVersion.ts`).

sbx location: `binaryPath` option, `SBX_MOCK_PATH`, `SBX_PATH`, `%LOCALAPPDATA%\DockerSandboxes\bin\sbx.exe`, then PATH. A configured but missing path is an error.

## Tests

`npm run test --workspace=flow-sandbox`. Tests run `SbxCliRuntime` against `src/testing/sbx-support/sbx-mock.mjs` through real child processes (state and call log in `SBX_MOCK_STATE_DIR`, failures via `SBX_MOCK_SCENARIO`). `FakeSandboxRuntime` and `SbxCliRuntime` share `testing/sbx-support/SandboxRuntimeContract.ts`.

Needs `bash` on PATH (Git for Windows on Windows): `CredentialProcessScript.test.ts` and `CredentialGlueInstaller.test.ts` run the real bash scripts. Without it they fail in `beforeAll` (`testing/checks/BashRequirement.ts`) with that message; they never skip. No test needs the real `sbx`, AWS, Docker or the network beyond loopback; `src/exec/launcher/McpInjectionInvariant.test.ts` stages the image's `mcp-server.cjs` itself, so no build step comes before the tests.

Mock fidelity, live check, limits, milestones M2 to M7 (credentials, lifecycle, harness, exec variant, `sandbox.exec`, images): [docs/reference.md](docs/reference.md).
