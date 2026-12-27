# authentication

Extension point S7: decides whether a peer may join the daemon.

- `v1.ts`: `AuthenticationProvider.authenticate` (synchronous) taking an `AuthenticationRequest` (token, sourceId, loopback) and returning an `AuthenticationResult` (ok, or refusal with a reason).
