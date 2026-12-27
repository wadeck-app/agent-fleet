# exec

The exec variant: one sbx VM per run, the engine stays on the host and each step process is started inside the VM with `sbx exec`.

- `launcher/`: The process launchers of the exec variant (sbx exec and host script), their environment allow-list, the MCP callback rule and the image MCP server staging.
- `reporting/`: What the wrapper tells the daemon and the user: routing statement, profile readiness, run hold, and the log shipper.
- `translation/`: Turning a step command into one that runs in the VM: command translation, environment filter, executable lookup, file staging, MCP config rewrite, and host path syntax.
- `wrapper/`: The wrapper process of the exec variant: its entry points, preflight checks, assignment and run end, and the sandbox preparation.
