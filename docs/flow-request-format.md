# Flow request and result documents (v1)

What a requester (for example the task tool on a coordinator) asks of flow, and what flow answers. Owned by flow. Says nothing about transport, ordering or delivery: any layer may carry the two JSON documents.

## Request

```json
{
  "v": 1,
  "kind": "flow-request",
  "requestId": "k4b48rqg",
  "flow": "sandbox-claude-3plus2",
  "project": "todo",
  "params": { "title": "Fix the login test", "description": "..." },
  "requester": "task-owner",
  "ref": { "kind": "task", "id": "k4b48rqg", "key": "TASK-39" },
  "createdAt": "2026-12-25T11:00:00Z"
}
```

| Field | Rule |
| --- | --- |
| `v` | `1`. Any other value is refused. |
| `kind` | `"flow-request"`. |
| `requestId` | 1 to 64 chars `[A-Za-z0-9._-]`, chosen by the requester. The same id is the same request: flow starts at most one run for it and resends the same result. |
| `flow` | A flow id, optionally `id@x.y.z`. The requester picks the flow; flow never maps a task type to a flow. |
| `project` | Name or id of a project registered on the worker. The flow is looked up there. |
| `params` | Flat object, string values only: they are the run inputs. The daemon does not check them when it accepts the run: a missing required input ends the run as `failed`, not `refused`. |
| `requester` | Free text, at most 80 chars, recorded in the run origin. |
| `ref` | Opaque object the requester wants back unchanged. At most 1 KiB. |
| `createdAt` | ISO 8601 UTC. |

The whole document is at most 16 KiB.

## Result

```json
{
  "v": 1,
  "kind": "flow-result",
  "requestId": "k4b48rqg",
  "status": "completed",
  "comment": "Run 9rsvv4cu completed in 163 s.",
  "executionId": "9rsvv4cu",
  "outputs": { "report": "start=... end=..." },
  "ref": { "kind": "task", "id": "k4b48rqg", "key": "TASK-39" },
  "by": "mac-m2",
  "finishedAt": "2026-12-25T11:03:00Z"
}
```

| `status` | Meaning |
| --- | --- |
| `completed` | The run ended `completed`. |
| `failed` | The run ended `failed`; `comment` carries its last error. |
| `cancelled` | The run was cancelled. |
| `refused` | No run was started: unknown `v`, malformed document, unknown flow, unknown project. `comment` names the cause and the fix. `executionId` is absent. |

- `comment` is at most 2000 chars and always says what happened; a failure is never silent.
- `outputs` is optional, string values, at most 8 KiB in total. Today the daemon does not keep a run's outputs, so a worker sends none.
- A document whose `requestId` cannot be read gets no result: flow logs it with the cause.
- `by` is the worker machine name; `executionId` is the id shown by `flow history` there.
- Every request gets exactly one final result; a duplicate request gets the same result again, never a second run.

## Worker configuration (`config.yml`, section `requests`)

Opt-in: with `enabled: false` the daemon reads no inbox. Any invalid value stops the daemon start with the key and the fix.

| Key | Default | Meaning |
| --- | --- | --- |
| `requests.enabled` | `false` | Starts the request loop in the daemon. While on, the daemon never idle-stops. |
| `requests.collectWorkers` | `false` | Coordinator role, independent of `enabled`: collects worker announcements (`flow-worker-directory.md`). |
| `requests.workerName` | none, required when enabled | This machine's name as known by `machine`; reported as `by`. No hostname fallback. |
| `requests.coordinator` | none, required when enabled | Machine that dispatches requests; receives this worker's `worker-registration` and `worker-presence`. |
| `requests.pollSeconds` | `30` | Seconds between inbox reads (and presence sends: keep it below `dispatch.presenceFreshnessSeconds`). Whole number, at least 5. |
| `requests.storeDir` | `<flow config dir>/requests` | Request records (idempotency memory). Absolute path or `~/...`. |

A failing `machine` is logged in the daemon log (`Requests: ...`) and retried at the next poll; the daemon keeps running.

### Availability (`docs/flow-worker-directory.md`)

After each poll the daemon sends, with `machine send <coordinator> <topic>` (topic = document kind, no key):

- `worker-registration`: at the first poll and whenever its content changes (flows of every registered project from `.flow/flows.yml` and the registry-side `flows.yml`, `capacity` = `queue.concurrency`, version). A flow file that cannot be read sends nothing and is logged.
- `worker-presence`: every poll. `running` = requests received or running; `freeSlots` = capacity minus those, at least 0.

A send that fails is logged and retried at the next poll. No `worker-unregistration` is sent yet.

## Versioning

A new optional field keeps `v: 1`. A change that removes or reinterprets a field is `v: 2`; a worker that does not know a version answers `refused`.
