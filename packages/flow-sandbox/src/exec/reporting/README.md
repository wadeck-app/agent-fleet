# reporting

What the wrapper tells the daemon and the user: routing statement, profile readiness, run hold, and the log shipper.

- `FlowSourceLookup.ts`: Reads flow's own registry of worker sources (`worker-sources.json` in flow's config directory), the file `flow worker source list` prints.
- `ProfileReadinessCheck.ts`: "Are you ready for this step?": a model step is ready when the credentials of its tool's host profile resolve (`aws configure export-credentials`, through the injected source).
- `ReadinessResponder.ts`: Answers the daemon's "are you ready for this step?" (`readiness_request`): `readiness_alive` at once (before any check), then `readiness_answer` with the same requestId.
- `RoutingPreflight.ts`: Startup statement about routing, from the one thing the wrapper can know: how its SOURCE was declared.
- `RunHoldAnnouncer.ts`: Tells the daemon which run this worker keeps its sandbox for (`worker_hold { executionId }`, `null` when none), so the daemon offers no step of another run to it meanwhile.
- `WorkerLogShipper.ts`: Copies what the wrapper process prints (its own stdout and stderr, the exact text of its log lines) to the daemon as `worker_log` messages, so the lines show in the daemon's worker log.
