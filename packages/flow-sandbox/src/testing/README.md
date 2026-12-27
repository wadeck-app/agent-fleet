# testing

Test support shared by the whole package. Never imported by production code.

- `checks/`: Assertion helpers and guards for tests: table rows in one test, expected failures, bash requirement, and the daemon isolation guard.
- `doubles/`: Recording and scripted stand-ins: observed lists, recording log and presence, scripted command runner, and path-only mounts.
- `sbx-support/`: Test support around the sbx CLI: the mock and replay scripts, their harness, captured fixtures, and the SandboxRuntime contract suite.
