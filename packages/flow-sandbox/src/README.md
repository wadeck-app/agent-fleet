# src

Source of flow-sandbox: runs flow steps inside sbx VMs, either with one VM per run and the engine on the host (`exec`) or with an inner worker behind a bridge (`harness`). Everything else here supports those two variants.

- `SandboxRuntime.ts`: The sandbox operations flow needs (create, exec, copy, network rules, secrets), independent of the tool behind them; implemented by `SbxCliRuntime` and `FakeSandboxRuntime`.
- `aws/`: AWS profile aliases, generated AWS config, region validation, credential export, Bedrock settings of the Codex model.
- `common/`: Error type, logging, bounded text.
- `credentials/`: Credential endpoint, renewal, VM placeholder, in-VM glue, launch secret filter.
- `exec/`: Exec variant, one sbx VM per run, steps started with `sbx exec`.
- `harness/`: Relay variant, wrapper plus inner worker plus token-guarded bridge.
- `leftover/`: Sandboxes left by a dead wrapper: presence records, liveness, list/remove command.
- `lifecycle/`: Sandbox naming, creation and cleanup, capacity, run metadata, crash handling.
- `network/`: Validation of host:port resources and per-sandbox network rules.
- `plugin/`: Tests of the flow plugin (`plugin.config.js`) and the AWS CLI stub.
- `runtime/`: sbx-independent parts around `SandboxRuntime`: fake, validation, model tool names, command execution.
- `sandbox-image/`: Image reference validation, build plan, recipe test, plugin bundler.
- `sbx/`: sbx CLI adapter: binary lookup, `SbxCliRuntime`, output parsing, prerequisite checks, pinned versions.
- `sbx-contract/`: Contract checks with sbx: fixtures, mock fidelity, live check, echo oracle.
- `secret-files/`: Temporary secret-carrying files readable by the current user only.
- `testing/`: Test support shared by the package; never imported by production code.
- `timing/`: Clocks, schedulers (system and fake), serial queue.
- `workspace/`: Host/sandbox path translation, mounts, workspace eligibility, tool store redirection, host facts.
