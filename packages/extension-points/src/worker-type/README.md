# worker-type

Extension point for a kind of worker supplied by a plugin (for example sandboxed), composing worker-source with a run-end and dispose lifecycle.

- `v1.ts`: `WorkerTypeFactory` building a `WorkerTypeInstance` (`source`, `guarantees`, `workspaces`, `run.onRunEnded`, `dispose`, deprecated `exclusive`) from a `WorkerTypeContext`; `RunEndEvent` and `RunEndReason`.
