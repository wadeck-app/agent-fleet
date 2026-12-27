# sbx-contract

Checks of the contract with sbx: captured fixtures, mock fidelity, the live contract check and its echo oracle.

- `EchoOracle.ts`: An HTTP server on 127.0.0.1 that logs the Authorization header of every request it receives and answers 200.
- `SbxContractCheck.ts`: The sbx features flow-sandbox relies on, checked against the REAL sbx so that a new version cannot change them unnoticed (sbx 0.55.0 silently stopped substituting secrets over plain HTTP).
- `SbxFixtureContract.test.ts`: The captured sbx fixtures (fixtures/sbx-<version>/) stay in the shape the parsers expect.
- `SbxMockFidelity.test.ts`: Fidelity of the sbx mock against the REAL captured outputs (.claude/docs/mock-fidelity.md).
- `SbxOutputParserSbx055.test.ts`: Tests only: SbxOutputParser on the sbx 0.55.0 fixtures.
- `SbxOutputParserSbx057.test.ts`: Tests only: SbxOutputParser on the sbx 0.57.0 fixtures.
