# checks

Assertion helpers and guards for tests: table rows in one test, expected failures, bash requirement, and the daemon isolation guard.

- `BashRequirement.ts`: Some tests run a REAL `bash` (the credential script and the glue installer are bash scripts).
- `DaemonIsolationGuard.ts`: Refuses to start a flow daemon (live checks, benchmarks, end-to-end tests) in an environment that can reach the user's real flow, project or app-core state, or the standard daemon port range of...
- `EachRow.ts`: `eachRow`, runs every row of a table inside one test (like `it.each`, one report entry).
- `ExpectedFailures.ts`: The SandboxError thrown by `action`.
