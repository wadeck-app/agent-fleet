# Worker directory and dispatch rule (v1)

How a machine that coordinates knows which machines can run a flow, and how it picks one for a request (`flow-request-format.md`). Any machine can coordinate. The registration is JSON, owned by flow, carried by `machine`.

## Registration

Each worker announces what it can run, at its first poll and whenever the content changes. The latest registration per machine wins (by `registeredAt`).

```json
{ "v": 1, "kind": "worker-registration", "machine": "mac-m2", "version": "2026.12.25-1275-729aef3a",
  "flows": [ { "flow": "sandbox-probe", "project": "flow-probe" } ], "registeredAt": "2026-12-25T11:00:00Z" }
```

Whether a registered machine is online comes from `machine`, never from flow: `machine list --json`, `peers[].reachable.state`. Only `direct` is online; any other state, or no `reachable` entry, is not.

## Worker side

- The registration goes to every peer of `machine list --json`: one `machine send <peer> worker-registration --stdin --key worker-registration-<machine>-<registeredAt> --json` each, never `--wake`. Exit 1 of `machine send` (not acknowledged yet) counts as sent.
- Peers whose reachability says `not on this network` are skipped (named once in the daemon log) and served when they are on it.
- The worker keeps what each peer already has in `<requests dir>/worker-announcement.state` (hash of the content, its date, peers served). Only the missing peers are served; a content change serves all. The date, hence the key, stays the same while the content does.
- A peer that fails is logged and retried at the next poll; the others are not affected.
- The registration is sent by one class (`MachineRegistrationBroadcast`) behind the `RegistrationBroadcast` port.

## Settings (`config.yml`, section `dispatch`; none is a constant)

Each is a whole number of seconds, at least 1; an invalid value or unknown key stops the load with the key, the file and the fix.

| Setting | Default | Meaning |
| --- | --- | --- |
| `dispatch.answerTimeoutSeconds` | 600 | Time a chosen worker has to list the request in `running` or answer with a result. |
| `dispatch.retrySeconds` | 30 | Interval at which a pending request is looked at again. |

## Coordinator side (code in `packages/flow-cli/src/requests/`)

Flow does not send requests, read results or send `flow-withdraw`: the coordinator's task-cli sends `flow-request`, reads `flow-result`, and calls `flow worker select` to choose the machine. The daemon fills the store when `requests.collectWorkers` is on (last section).

- `WorkerDirectory` reads the topic `worker-registration` from the machine inbox, validates, saves, then acks. A malformed document is logged with its reason and acked (it never loops). A document not newer than the kept one is logged and acked.
- The latest registration per machine is kept in `<flow config dir>/worker-directory/<machine>.json` (`FileWorkerDirectoryStore`).
- `PeerOnlineState` (port; `MachinePeerOnlineState` calls `machine list --json`) says which peers are online. Output that is not the expected JSON fails with the output excerpt and a fix, never a guess.
- `WorkerSelector.select` is pure: it takes the directory and the set of online machines, and returns `{ kind: 'worker', worker, asleep }` (`asleep`: not online, the caller asks machine to wake it) or `{ kind: 'pending', reason }`.
- Workers the caller excludes (no answer) are skipped. When every candidate is excluded the reason is `every registered worker for <flow> was asked and did not answer`.

## Selection rule

For a request `(flow, project)`, in this order:

1. Candidates = registered machines whose `flows` list `(flow, project)`, minus the excluded ones. No candidate: the request stays pending with the reason `no registered worker can run <flow> in <project>`.
2. An online candidate: pick it, ties by machine name. Send the request.
3. Otherwise a registered candidate that is not online: pick it, ties by machine name. Send the request and ask machine to wake that machine. Flow has no wake code of its own.

A busy worker is never skipped: the worker's own queue holds the run.

## A chosen worker that never answers

After `dispatch.answerTimeoutSeconds` without a `running` listing or a result, the request returns to the pool:

1. The dispatcher sends a `flow-withdraw` to the first machine: `{ "v": 1, "kind": "flow-withdraw", "requestId": "..." }`. A worker that has not started the request drops it; one that has started it keeps it and answers normally.
2. The rule above is applied again, skipping that machine for this request until the next timeout.
3. The first result received for a `requestId` is the result; any later one is logged and ignored (`by` shows who answered).

## What `flow worker list --machines` prints

Reads the directory store and `machine list --json` (not the daemon connections); cannot be combined with `--json` or `--follow`. Fails with `no worker announced itself yet; check that requests.enabled is true on the workers and requests.collectWorkers is true on this machine (daemon restarted)` when no registration was ever received. One line per registered machine, ordered by name (ages: `s`, `min`, `h`, `d`):

- `thinkcentre  registered, online`
- `mac-m2  registered, offline (last registration 12 min ago)`

## Coordinator configuration and `flow worker select`

`requests.collectWorkers: true` (default `false`) makes the daemon call `WorkerDirectory.ingest()` once per `requests.pollSeconds` cycle and never idle-stop. It is independent of the worker role: no `workerName` needed, and `requests.enabled` keeps its own required key. Set it on every machine you coordinate from. Daemon log: `Requests: collecting worker announcements`. Restart the daemon after changing it.

`flow worker select <flow> <project> [--exclude <worker>]... [--json]` applies the selection rule to the store and the online peers, and prints one line:

- `{"worker":"<name>","asleep":bool}`, or in words `worker: <name> (online)` / `worker: <name> (asleep: ask machine to wake it ...)`.
- `{"pending":true,"reason":"..."}`, or `pending: <reason>`.

Exit 0 for both answers; 2 on a usage error; 1 when the directory is empty (`no worker announced itself yet; ... requests.collectWorkers ...`), unreadable, or when `machine list --json` cannot be read.
