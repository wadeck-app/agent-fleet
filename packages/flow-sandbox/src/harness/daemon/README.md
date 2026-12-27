# daemon

The wrapper's side of the daemon link: frame size fit, link, reporter, relay registration, and the assignment wait.

- `AssignmentWait.ts`: What the relay harness waits for during one assignment: the outcome, then the inner worker being free again.
- `DaemonFrameFit.ts`: Makes a message fit the daemon's frame limit the way flow's own worker does (flow-cli `Worker.ts`), by calling the same functions: a finished step's `step_completed` is fitted by cutting...
- `DaemonLink.ts`: The wrapper's WebSocket to the daemon: a worker connection, minimal.
- `DaemonReporter.ts`: What a wrapper sends to the daemon: every message is fitted to the frame limit, a failed send is logged, never thrown.
- `RelayRegistration.ts`: The `ready` the daemon sees.
