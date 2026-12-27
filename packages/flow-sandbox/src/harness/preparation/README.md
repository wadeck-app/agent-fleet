# preparation

Sandbox preparation of the relay variant: the preparer port, the credentialed preparer and the VM proxy environment.

- `CredentialedSandboxPreparer.ts`: The relay variant of "sandbox ready for a run" (M2 + G1): 1.
- `SandboxPreparer.ts`: Sets a freshly created sandbox up for relay steps: credentials, network rules, tool stores, bridge token.
- `VmProxyEnvironment.ts`: Reads the proxy variables out of the output of `env` run in the VM.
