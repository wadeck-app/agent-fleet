# launcher

The process launchers of the exec variant (sbx exec and host script), their environment allow-list, the MCP callback rule and the image MCP server staging.

- `HostScriptEnvironment.ts`: The environment of a script step that runs on the wrapper's machine (`host: true`).
- `HostScriptLauncher.ts`: `ProcessLauncher` of a script step that runs on the wrapper's machine (`host: true`).
- `ImageMcpServerStager.ts`: Puts the engine's `mcp-server.cjs` where the sandbox image expects it (`<directory>/mcp-server.cjs`, unmodified: the image runs the very file the engine ships).
- `McpCallbackRules.ts`: The network rule that lets ONE step's MCP forwarder reach the engine's callback server on the host.
- `McpInjectionInvariant.test.ts`: Tests only: the MCP tool surface the sandbox gets.
- `SandboxChildProcess.ts`: The part of `ChildProcess` the engine uses, for a process that runs in a sandbox through `sbx exec`.
- `SbxProcessLauncher.ts`: `ProcessLauncher` that runs every step process INSIDE the run's sandbox with `sbx exec` (exec variant).
