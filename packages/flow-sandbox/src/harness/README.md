# harness

The relay variant: a wrapper that keeps one VM per run, an inner worker inside it, and a token-guarded bridge between the two.

- `bridge/`: The host-to-VM bridge: its token guard, the bridge server, and the launcher of the inner worker.
- `daemon/`: The wrapper's side of the daemon link: frame size fit, link, reporter, relay registration, and the assignment wait.
- `inner/`: VM-side shim of the bridge (bundled into the image as inner-bridge.cjs).
- `preparation/`: Sandbox preparation of the relay variant: the preparer port, the credentialed preparer and the VM proxy environment.
- `protocol/`: Messages exchanged with the daemon and the inner worker, the assignment fields and their rewrite, returned paths, and the guard on messages coming from inside the VM.
- `run/`: The relay wrapper process: main, run orchestration, configuration, and the command runner with the wrapper environment.
