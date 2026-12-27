# inner

Code that runs inside the VM for the relay variant: it connects the unmodified flow worker to the host bridge without exposing the bridge token to the worker.

- `InnerBridgeMain.ts`: Entry of `/opt/flow/inner-bridge.cjs`; reads `FLOW_BRIDGE_URL`, `FLOW_BRIDGE_TOKEN`, `FLOW_INNER_WORKER`, starts the worker and the shim, strips the bridge variables from the worker environment.
- `InnerBridgeShim.ts`: Listens on loopback for the worker, dials the host bridge with the token header (via Node's built-in WebSocket so the sbx proxy substitutes it), relays text frames both ways.
- `InnerBridgeShim.test.ts`: Tests the shim against a fake host and fake workers: token header, relay, refusal handling.
