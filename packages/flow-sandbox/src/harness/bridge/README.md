# bridge

The host-to-VM bridge: its token guard, the bridge server, and the launcher of the inner worker.

- `BridgeTokenGuard.ts`: The per-sandbox secret the inner worker presents on the WebSocket upgrade.
- `HarnessBridge.ts`: The server the inner worker dials from inside the VM (`ws://host.docker.internal:<port>`, reached through the sbx proxy, which swaps the token placeholder in the header for the real token).
- `InnerWorkerLauncher.ts`: Starts the process that runs the flow worker inside a sandbox.
