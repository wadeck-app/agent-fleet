# Worker directory and dispatch rule (v1)

How a machine that coordinates knows which machines can run a flow, and how it picks one for a request (`flow-request-format.md`). Any machine can coordinate. Registration is a replicated command (`flow-distribute.md`): every machine applies the same log, so every machine holds the same directory with no setting.

## Registration

A worker proposes `register` when its content changes (flows, version) and `unregister` on a graceful stop. The date of the entry is the date set by the proposer, the id is the log's proposal id; both come from the command (pure applier, no clock).

Register body (stdin, JSON, 4 KiB at most, strict keys, no control characters, no repeated `(project, flow)`):

```json
{ "version": "2026.12.25-1275-729aef3a", "flows": [ { "flow": "sandbox-probe", "project": "flow-probe" } ] }
```

Stored per machine in `<flow config dir>/worker-directory/` as the registration (`kind: worker-registration`, `registeredAt` = the entry date) plus the `entry` id and `by`; an unregister leaves a `.removed` mark that also keeps `by`.

## Ownership of a name

`by` is the identity of the proposer (`MACHINE_LOG_PROPOSER`, the machine id, never the name). The first applied register or unregister of a name records it; it is derived from the log only, so every machine replaying the same log order reaches the same verdict.

| Event | Result |
| --- | --- |
| register or unregister, name not seen | records `by` |
| same `by` as recorded | the apply rules below |
| other `by` (also on a removed name) | refused (exit 3, plugin 10): `<name> is registered by <by>: only that machine can change it.`; nothing changes |
| entry or mark written before `by` existed | unbound: the next applied command binds it |

The check runs before the date rules. Two proposers racing for a free name are decided by the log order.

## Apply rules (per machine, by entry date)

| Event | Result |
| --- | --- |
| register at or before the removal mark | no-op |
| register older than the kept one | no-op |
| register same date, same content | no-op (already applied) |
| register same date, other content | the greater content string wins |
| register newer | replaces (also refreshes the date for the same content) |
| unregister older than the kept registration | no-op |
| unregister otherwise | removes the entry, writes the mark |

The result does not depend on the arrival order, and replaying an entry changes nothing.

Whether a registered machine is online comes from `machine`, never from flow: `machine list --json`, `peers[].reachable.state`. Only `direct` is online; any other state, or no `reachable` entry, is not.

## Settings (`config.yml`, section `dispatch`; none is a constant)

Each is a whole number of seconds, at least 1; an invalid value or unknown key stops the load with the key, the file and the fix.

| Setting | Default | Meaning |
| --- | --- | --- |
| `dispatch.answerTimeoutSeconds` | 600 | Time a chosen worker has to list the request in `running` or answer with a result. |
| `dispatch.retrySeconds` | 30 | Interval at which a pending request is looked at again. |

## Reading side (code in `packages/flow-cli/src/requests/`)

Flow does not send requests, read results or send `flow-withdraw`: the coordinator's task-cli sends `flow-request`, reads `flow-result`, and calls `flow worker select` to choose the machine.

- `PeerOnlineState` (port; `DistributePeerOnlineState` calls `machine list --json`) says which peers are online. Output that is not the expected JSON fails with the output excerpt and a fix, never a guess.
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

Reads the directory store and `machine list --json` (not the daemon connections); cannot be combined with `--json` or `--follow`. Fails with `no worker is registered yet; check that requests.enabled is true on the workers and that the alias and the allow-set of "flow distribute" are signed on every machine (flow distribute check, docs/flow-distribute.md)` when the directory is empty. One line per registered machine, ordered by name (ages: `s`, `min`, `h`, `d`):

- `thinkcentre  registered, online`
- `mac-m2  registered, offline (last registration 12 min ago)`

## `flow worker select`

Needs no configuration while the directory names only this machine; otherwise `requests.transport: distribute` (`requests.collectWorkers` was removed; setting it stops the config load with a message).

`flow worker select <flow> <project> [--exclude <worker>]... [--json]` applies the selection rule to the store and the online peers, and prints one line:

- `{"worker":"<name>","asleep":bool}`, or in words `worker: <name> (online)` / `worker: <name> (asleep: ask machine to wake it ...)`.
- `{"pending":true,"reason":"..."}`, or `pending: <reason>`.

Exit 0 for both answers; 2 on a usage error; 1 when the directory is empty, unreadable, or when `machine list --json` cannot be read.
