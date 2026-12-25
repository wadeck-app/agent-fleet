# Worker directory and dispatch rule (v1)

How a coordinator PC knows which machines can run a flow, and how it picks one for a request (`flow-request-format.md`). The documents below are JSON, owned by flow, and carried by whatever machine offers; their format does not depend on the carrier.

## Two facts per machine

| Fact | Document | Lifetime |
| --- | --- | --- |
| Registered | `worker-registration` | Durable: valid until a `worker-unregistration`. |
| Awake and free now | `worker-presence` | Fresh only: valid for `dispatch.presenceFreshnessSeconds`. |

A sleeping machine publishes nothing, so "asleep" is derived (registered, no fresh presence), never announced.

```json
{ "v": 1, "kind": "worker-registration", "machine": "mac-m2", "version": "2026.12.25-1275-729aef3a",
  "capacity": 1, "flows": [ { "flow": "sandbox-probe", "project": "flow-probe" } ], "registeredAt": "2026-12-25T11:00:00Z" }
{ "v": 1, "kind": "worker-presence", "machine": "mac-m2", "at": "2026-12-25T11:20:00Z", "freeSlots": 1, "running": ["k4b48rqg"] }
{ "v": 1, "kind": "worker-unregistration", "machine": "mac-m2", "at": "2026-12-25T12:00:00Z" }
```

`running` lists the `requestId` of every request the machine holds (started or waiting for a slot). The latest document per machine and kind wins.

## Settings (`config.yml`, section `dispatch`; none is a constant)

Each is a whole number of seconds, at least 1; an invalid value or unknown key stops the load with the key, the file and the fix.

| Setting | Default | Meaning |
| --- | --- | --- |
| `dispatch.presenceFreshnessSeconds` | 120 | A presence older than this is "not awake". Keep it above `requests.pollSeconds` of the workers. |
| `dispatch.answerTimeoutSeconds` | 600 | Time a chosen worker has to list the request in `running` or answer with a result. |
| `dispatch.retrySeconds` | 30 | Interval at which a pending request is looked at again. |

## Coordinator side (code in `packages/flow-cli/src/requests/`)

Flow does not send requests, read results or send `flow-withdraw`: the coordinator's task-cli sends `flow-request`, reads `flow-result`, and calls `flow worker select` to choose the machine. The daemon fills the store when `requests.collectWorkers` is on (last section).

- `WorkerDirectory` reads the topics `worker-registration` and `worker-presence` from the coordinator's inbox, validates, saves, then acks. A malformed document is logged with its reason and acked (it never loops). A document not newer than the kept one (`registeredAt` / `at`) is logged and acked.
- The latest registration and presence per machine are kept in `<flow config dir>/worker-directory/<machine>.json` (`FileWorkerDirectoryStore`).
- `WorkerSelector.select` is pure and returns `{ kind: 'worker', worker, asleep }` (`asleep`: the caller asks machine to wake it) or `{ kind: 'pending', reason }`. "Last seen" is the later of the presence and the registration date.
- Workers the caller excludes (no answer) are skipped. When every candidate is excluded the reason is `every registered worker for <flow> was asked and did not answer`.

## Selection rule

For a request `(flow, project)`, in this order:

1. Candidates = registered machines whose `flows` list `(flow, project)`. None: the request stays pending with the reason `no registered worker can run <flow> in <project>`.
2. A candidate that is awake (fresh presence) with `freeSlots > 0`: pick the one with the most free slots; ties by machine name. Send the request.
3. Otherwise a candidate that is registered but asleep: pick the one seen most recently; ties by machine name. Send the request and ask machine to wake that machine. Flow has no wake code of its own.
4. Otherwise (every candidate is awake and busy): the request stays pending with the reason `every registered worker for <flow> is busy`, retried every `dispatch.retrySeconds`.

## A chosen worker that never answers

After `dispatch.answerTimeoutSeconds` without a `running` listing or a result, the request returns to the pool:

1. The dispatcher sends a `flow-withdraw` to the first machine: `{ "v": 1, "kind": "flow-withdraw", "requestId": "..." }`. A worker that has not started the request drops it; one that has started it keeps it and answers normally.
2. The rule above is applied again, skipping that machine for this request until the next timeout.
3. The first result received for a `requestId` is the result; any later one is logged and ignored (`by` shows who answered).

## What `flow worker list --machines` prints

Reads the directory store (not the daemon connections); cannot be combined with `--json` or `--follow`. Fails with `no worker announced itself yet; check requests.coordinator on the workers (and that requests.enabled is true there)` when no registration was ever received. One line per registered machine, ordered by name, in words (ages: `s`, `min`, `h`, `d`):

- `mac-m2  registered, asleep (last seen 12 min ago)`
- `thinkcentre  awake, free (1 of 2 slots)`
- `pc-wfollonier  awake, busy (0 of 1 slots, running k4b48rqg)`
- `yoga6  not registered` is not printed: only registered machines appear.

## Coordinator configuration and `flow worker select`

`requests.collectWorkers: true` (default `false`) makes the daemon call `WorkerDirectory.ingest()` once per `requests.pollSeconds` cycle and never idle-stop. It is independent of the worker role: no `workerName` or `coordinator` needed, and `requests.enabled` keeps its own required keys. Daemon log: `Requests: collecting worker announcements`. Restart the daemon after changing it.

`flow worker select <flow> <project> [--exclude <worker>]... [--json]` applies the selection rule to the store (`dispatch.*` settings) and prints one line:

- `{"worker":"<name>","asleep":bool}`, or in words `worker: <name> (awake, free)` / `worker: <name> (asleep: ask machine to wake it ...)`.
- `{"pending":true,"reason":"..."}`, or `pending: <reason>`.

Exit 0 for both answers; 2 on a usage error; 1 when the directory is empty (`no worker announced itself yet; ... requests.collectWorkers ...`) or unreadable.
