# run

The relay wrapper process: main, run orchestration, configuration, and the command runner with the wrapper environment.

- `EnvironmentCommandRunner.ts`: Gives every command run through it a fixed environment (instead of the one of this process).
- `HarnessConfig.ts`: Strict command line and environment of the harness: an unknown option, a missing value or a bad value is an error.
- `HarnessMain.ts`: Entry of the development harness (M4): `node --import tsx packages/flow-sandbox/scripts/HarnessWrapper.mjs <options>`, launched by a built-in:command source.
- `HarnessWrapper.ts`: The relay harness.
