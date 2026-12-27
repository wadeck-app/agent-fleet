# runtime

Parts around the SandboxRuntime port that do not depend on sbx: the in-memory fake, request and option validation, model tool names, and command execution.

- `CommandRunner.ts`: Runs a host command to completion.
- `FakeSandboxRuntime.ts`: In-memory SandboxRuntime for the tests of the components built on top of it.
- `ModelTool.ts`: The model CLIs a sandbox can run.
- `NodeCommandRunner.ts`: CommandRunner over `child_process.spawn`: `shell: false`, hidden window, time limit, output cap.
- `SandboxOptionsParser.ts`: Validates the untyped `options:` block a config file declared for the sandbox plugins.
- `SandboxRequestValidator.ts`: Rules every SandboxRuntime implementation applies to a request before doing anything.
