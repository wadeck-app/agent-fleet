# step-distribution

Extension point S3: orders the workers already allowed to run a step. Ordering only, never filtering.

- `v1.ts`: `StepDistributionProvider.order` returning exactly the candidates it received, in trial order; re-exports `WorkerCandidate`.
