# protocol

Messages exchanged with the daemon and the inner worker, the assignment fields and their rewrite, returned paths, and the guard on messages coming from inside the VM.

- `AssignmentFields.ts`: The parts of reading a daemon `assign` that the relay variant (AssignmentRewriter, which translates paths for the inner worker) and the exec variant (ExecAssignment, which keeps host paths for the...
- `AssignmentRewriter.ts`: Daemon to inside: the `assign` message is the only one that is forwarded, rebuilt from its known fields, with - `workspaceDir`, `outputsDir` and `cwd` translated to the paths the sandbox sees...
- `HarnessMessages.ts`: Wire facts the harness depends on, copied from `flow-cli/src/ipc/Protocol.ts` (flow-sandbox must not depend on flow-cli).
- `InsideMessageGuard.ts`: The closed message set from the inside to the daemon (plan decision 21).
- `ReturnedPaths.ts`: Paths a step reports back (`meta.session_file`, `meta.files_written`) are sandbox paths.
