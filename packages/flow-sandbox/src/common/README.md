# common

Small helpers every other part uses: the error type, logging, and bounded text.

- `BoundedText.ts`: Text kept at a bounded size: the first and the last `keep` characters of everything appended, with a marker saying how much was left out.
- `ErrorText.ts`: The message of a caught value, for log lines and error texts.
- `SandboxError.ts`: Every failure of the sandbox layer.
- `SandboxLog.ts`: Where the sandbox layer reports what it did (credential issuance, rule changes, refused requests).
- `WrapperLog.ts`: The log of a wrapper process: stderr (the daemon forwards it as `[source <id>] ...`) plus, when asked, a file.
