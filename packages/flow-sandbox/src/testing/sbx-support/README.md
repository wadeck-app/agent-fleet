# sbx-support

Test support around the sbx CLI: the mock and replay scripts, their harness, captured fixtures, and the SandboxRuntime contract suite.

- `MockSbxHarness.ts`: A mock sbx with its own state directory, plus helpers to run SbxCliRuntime against it through a real child process.
- `SandboxRuntimeContract.ts`: Behaviour every SandboxRuntime must have.
- `SbxFixtures.ts`: The REAL sbx outputs captured by scripts/CaptureSbxFixtures.mjs.
- `sbx-mock.mjs`: (no description yet)
- `sbx-replay.mjs`: (no description yet)
