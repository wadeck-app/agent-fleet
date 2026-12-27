# sbx

The sbx CLI adapter: locating and running the binary, the SbxCliRuntime, parsing its output, introspection and prerequisite checks, the pinned sbx versions.

- `DefaultSbxPath.test.ts`: The sbx path the dev and live scripts use.
- `PinnedSbxVersion.ts`: The `sbx` versions this package is validated against: each has captured fixtures (fixtures/sbx-<version>/) that the parsers and the mock fidelity tests read.
- `SbxBinaryLocator.ts`: Finds the sbx executable.
- `SbxCliRuntime.ts`: The only class that builds `sbx` command lines.
- `SbxIntrospection.ts`: Read-only views of the sbx installation, parsed from `--json` outputs.
- `SbxOutputParser.ts`: Turns sbx output into typed values.
- `SbxPrerequisiteCheck.ts`: Checks that this machine can run sandboxes, and REPORTS (never changes) the settings that decide how isolated they are.
- `SbxProcess.ts`: Runs one sbx process: `shell: false`, hidden window, streamed output, abort and time limit.
- `SbxStartNoticeFilter.ts`: Drops the notice `sbx exec` prints on STDERR when it had to start a stopped sandbox (fixture `exec-after-stop`): the line "sandbox <name> started" preceded by a check mark (see noticeFor).
