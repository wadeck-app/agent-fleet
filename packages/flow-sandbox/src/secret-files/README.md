# secret-files

Temporary files that carry secrets, readable by the current user only.

- `PrivateAcl.ts`: Makes a file or directory THIS PROCESS created readable by the current user only.
- `PrivateEnvFile.ts`: A `KEY=value` file in a private temporary directory, handed to `sbx exec --env-file` so that values (which may be credentials) never appear on a command line or in a process list.
- `PrivateSecretFile.ts`: A file holding one sandbox's credential-endpoint secret, in its own owner-only directory (modes; on Windows the ACL is restricted to the current user, see PrivateAcl) under the host temporary...
