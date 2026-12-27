# worker-acceptance

Extension point S4: decides whether a worker may run a step. A routing boolean, not a security boundary.

- `v1.ts`: `WorkerAcceptanceProvider.accepts` with `WorkerAcceptanceRequest`, `StepPlacement` (labels, project, shell, requires, workspace kind) and `WorkerCandidate`.
