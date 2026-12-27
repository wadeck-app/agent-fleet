# translation

Turning a step command into one that runs in the VM: command translation, environment filter, executable lookup, file staging, MCP config rewrite, and host path syntax.

- `HostPaths.ts`: Windows-style absolute path (`<drive>:\x`, `<drive>:/x`).
- `McpConfigRewriter.ts`: The MCP config file the engine writes for a model step (`{ mcpServers: { flow: { command, args, env } } }`) names the HOST: `command` is the host node, `args` the host path of `mcp-server.cjs`,...
- `StepCommandTranslator.ts`: Turns the spawn call the engine would make on the host into the command line, working directory and environment the VM runs.
- `VmEnvironmentFilter.ts`: Environment of a step process, turned into the one the VM may receive.
- `VmExecutableLookup.ts`: `ProcessLauncher.lookupExecutable` is synchronous (the engine calls `execSync` today) while reaching the VM is not, so the lookup is answered from a table that `prime` fills with ONE `exec` in the...
- `VmFileStager.ts`: Model providers and the script executor write their files (script text, MCP config, Claude settings) to the HOST temp directory and pass the path on the command line.
