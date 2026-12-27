# doubles

Recording and scripted stand-ins: observed lists, recording log and presence, scripted command runner, and path-only mounts.

- `ObservedList.ts`: A list a test fills from an event handler and awaits on: `waitFor` resolves in the very turn of the push that makes the predicate true.
- `PureMounts.ts`: Stand-in for RunMounts that touches no file system: the two mounts exist only as strings, in the path syntax of the `platform` given (`win32` or `linux`), so the same test runs for both flavours...
- `RecordingPresence.ts`: In-memory presence for tests: records publications and answers liveness from what was published or set.
- `RecordingSandboxLog.ts`: A SandboxLog that keeps every line, for tests.
- `ScriptedCommandRunner.ts`: A CommandRunner for tests: answers each call from a queue (or one fixed outcome) and records the requests.
