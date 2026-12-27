# leftover

Sandboxes left behind by a dead wrapper: presence records, process liveness, and the leftover list/remove command.

- `LeftoverCommand.ts`: `leftover list|remove <name>`: argument handling and output for the script in scripts/LeftoverCli.mjs.
- `LeftoverMain.ts`: `leftover list | remove <name> [--force]` over the real sbx and the real presence directory (decision 26: explicit command only, never automatic).
- `LeftoverSandboxes.ts`: The plugin's sandboxes that exist right now, found by the owner marker in the name (RunSandboxName).
- `PresenceDirectory.ts`: Where the wrappers publish their presence files (WrapperPresence).
- `ProcessLiveness.ts`: True when a process with this pid exists (signal 0 checks without sending anything).
- `WrapperPresence.ts`: File-based presence: one `<wrapperId>.json` per wrapper in a directory, holding its pid and current run.
