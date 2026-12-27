# credentials

Credentials of a sandbox: the host endpoint that issues them, renewal, the placeholder the VM holds, the glue installed in the VM, and the filter that keeps launch secrets out of children.

- `CredentialGlueInstaller.ts`: Writes the VM-side files of the credential path: the credential_process script (mode 0700) and the AWS config file that uses it.
- `CredentialPlaceholder.ts`: Placeholder the VM holds instead of the host credential secret (credential variant).
- `CredentialProcessScript.ts`: The bash script placed in the VM that AWS tools run as `credential_process = <script> <alias>`.
- `CredentialSubstitutionCheck.ts`: Preparation-time proof that the sbx proxy substitutes the credential placeholder: runs, in the sandbox, the same request as the credential_process script (curl to `host.docker.internal:<port>`...
- `HostCredentialEndpoint.ts`: HTTP server that hands short-lived AWS credentials to sandboxes.
- `ProviderSecrets.ts`: Gives a sandbox the API key of a model provider through `sbx secret set <service> --sandbox <name>`: the sbx proxy injects the key into requests to that provider, the VM never holds it.
- `RenewingCredentialSource.ts`: Renews an expired AWS SSO session ON DEMAND: when the inner source says `sso-expired`, the configured renewer runs ONCE for that profile (calls arriving meanwhile wait for the same run, whatever...
- `SandboxCredentialAccess.ts`: Wires one sandbox to the host credential endpoint, in this order: grant (bearer secret + aliases) -> private secret file -> network rules -> VM-side script and AWS config (the exec starts the VM)...
- `WorkerCredentialFilter.ts`: The launch credential (`FLOW_WORKER_TOKEN`) and the other `FLOW_WORKER_*` variables a daemon gives a wrapper are for the wrapper's own registration.
