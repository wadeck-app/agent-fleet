# plugin

Tests of the sandbox flow plugin (`plugin/plugin.config.js`, plain JavaScript loaded by the daemon) and a stand-in for the `aws` CLI.

- `SandboxPlugin.test.ts`: Manifest, option names and strict parsing, factory refusals, requirement-only routing, guarantees, `obtainWorker`, wrapper process arguments and failures.
- `SandboxPlugin.posixPath.test.ts`: Loads the plugin with the POSIX `node:path` to check `sbxPath` validation on any host.
- `SandboxPluginArtifact.test.ts`: Bundles the plugin, copies it where no `node_modules` is reachable, loads it with flow's real `PluginLoader` and `WorkerTypeInstances`.
- `SandboxPluginE2e.test.ts`: Real flow daemon plus built plugin plus exec wrapper with the sbx mock, no VM: sbx command lines, `requires: [sandbox]` routing, host steps, implicit agent confinement, option errors, AWS profile readiness.
- `aws-stub.mjs`: Test-only `aws` stand-in (`FLOW_SANDBOX_AWS_STUB`) answering `configure export-credentials --profile <p> --format process` for `mock-profile`, `expired-sso` and unknown profiles; refuses any other command line.
