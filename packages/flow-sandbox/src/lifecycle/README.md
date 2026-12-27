# lifecycle

Lifetime of a sandbox: naming, creation and its failure cleanup, capacity, per-run metadata, cleanup of what a wrapper created, crash handling.

- `CleanupStack.ts`: What a wrapper must undo when it ends, however it ends: each resource registers its undo right after it is acquired, so a failure at any later point of the startup (or a crash) still releases...
- `CrashGuard.ts`: Makes a crash of the wrapper FAIL SAFE.
- `FailedCreateCleanup.ts`: What to do after `sbx create` fails.
- `RunMetaDirectory.ts`: The host directory of a run's `.meta`, from the assignment's execution context, the way the daemon's worker adapter derives it: `outputsDir` is `<meta>/outputs`.
- `RunSandboxName.ts`: Format: `flow-sbx-<wrapperId>-<executionId>`, at most 63 characters.
- `SandboxCapacity.ts`: The cap on sandboxes that run at the same time (T-13), shared by every SandboxLifecycle of one process.
- `SandboxLifecycle.ts`: The sandbox of ONE worker.
- `SandboxLifecycleTypes.ts`: Types of the lifecycle, including why a run ended.
- `StaleTempSweep.ts`: A wrapper that is killed hard (not through its crash handler: a power cut, a task kill) leaves its secret directories in the temp directory, and on Windows nothing but the account's temp folder...
