# worker-source

Extension point S1: makes one worker join the daemon, by contacting a running one or creating one on demand.

- `v1.ts`: `WorkerSourceProvider.obtainWorker` with `WorkerRequest` (endpoint, one-shot auth token, sourceId, projects) and optional `WorkerObtainResult` (`launched: false` returns the unused credential).
