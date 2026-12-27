# sbx-support

Test support around the sbx CLI: the mock and replay scripts, their harness, captured fixtures, and the SandboxRuntime contract suite.

- `MockSbxHarness.ts`: A mock sbx with its own state directory, plus helpers to run SbxCliRuntime against it through a real child process.
- `SandboxRuntimeContract.ts`: Behaviour every SandboxRuntime must have.
- `SbxFixtures.ts`: The REAL sbx outputs captured by scripts/CaptureSbxFixtures.mjs.
- `sbx-mock.mjs`: mock `sbx` CLI for deterministic tests (selected by `SBX_MOCK_PATH`).
- `sbx-replay.mjs`: replays the captured outputs of one real sbx version (`SBX_REPLAY_VERSION`).
