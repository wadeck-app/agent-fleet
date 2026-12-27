# wrapper

The wrapper process of the exec variant: its entry points, preflight checks, assignment and run end, and the sandbox preparation.

- `ExecAssignment.ts`: Daemon to engine, in the exec variant.
- `ExecMain.ts`: Entry of the exec variant (milestone M7): `node --import tsx packages/flow-sandbox/scripts/ExecWrapper.mjs <options>`, launched by a built-in:command source.
- `ExecRunEnd.ts`: `run_end` of the daemon: a run this wrapper served is over (flow-cli `RunEndCoordinator`, sent once per run to the workers that declared `run-events` and were handed a step of it).
- `ExecSandboxPreparer.ts`: The exec variant of "sandbox ready for a run": the M2 credential access (sandbox-scoped network rules, credential secret, VM-side `credential_process` glue) and, per model tool, the session store...
- `ExecWrapper.ts`: The exec variant of the sandbox worker.
- `RequiresGuard.ts`: The guarantees the sandbox worker type vouches for (the exec variant).
- `WrapperBundleMain.ts`: entry of the bundled `wrapper.cjs`: runs `runWrapperEntry`, turns a failure into stderr text and exit code 1.
- `WrapperEntry.ts`: The three things `wrapper.cjs` does (the sandbox plugin starts it, see plugin/plugin.config.js): - `wrapper.cjs preflight <options>`: checks the options and this machine, runs nothing, exits 0 or...
- `WrapperPreflight.ts`: `wrapper.cjs preflight <options>`: what the sandbox plugin asks before it builds a source, so that a machine that cannot run sandboxes fails when the source is first used, with the fix, and not at...
