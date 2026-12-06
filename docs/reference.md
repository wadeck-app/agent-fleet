# Reference

_Moved from README -- see [README](../README.md) for the overview._

### Test infrastructure

| Package               | Role                                                                             |
| --------------------- | -------------------------------------------------------------------------------- |
| `packages/test-utils` | Shared test factories, mock builders, REST API helpers. Dev-only dependency.     |
| `packages/e2e-web`    | Playwright end-to-end test suite against the full running web app and Storybook. |

## Dependency graph

```
shared-common           (no local deps)
shared-orch-worker      (no local deps)
flow-engine          <-  shared-common, shared-orch-worker
orchestrator         <-  flow-engine, shared-common, shared-orch-worker
worker               <-  flow-engine, shared-common, shared-orch-worker
shared-frontend-backend <- shared-common
web-backend          <-  orchestrator, shared-common, shared-frontend-backend, shared-orch-worker
web-frontend         <-  shared-frontend-backend
legacy-cli           <-  orchestrator, shared-common, shared-orch-worker
```

## Quick start

```bash
npm install

# Start the full stack (orchestrator + web-backend)
npm run dev

# Start a worker (separate terminal)
npm run worker:flow

# Submit a task via CLI
npm run add-task create "Add user authentication" high
```

Web UI: `http://localhost:5320`
Web backend API: `http://localhost:3320`

## Flow CLI

Standalone alternative to the web stack. One binary, no server required.

```bash
npm install -g @wadeck-app/flow-cli

flow start                              # start background daemon
flow run ./my-flow.yml                  # run a flow
flow show <execution-id>                # inspect an execution (--io: what each step received and produced)
flow logs                               # tail today's daemon log
flow cli update                         # manual update
```

| Command            | Description                                                  |
| ------------------ | ------------------------------------------------------------ |
| `flow start/stop`  | Manage the background daemon                                 |
| `flow status`      | Show daemon state (running/stopped/pid); headless Linux: [linux-daemon.md](linux-daemon.md) |
| `flow run`         | Execute a flow YAML                                          |
| `flow validate`    | Validate a flow YAML without running                         |
| `flow show`        | Inspect a past execution                                     |
| `flow history`     | List recent executions (times are UTC)                       |
| `flow cost`        | Cost of past executions (`--by flow\|input:<name>`, `--since`, `--json`) |
| `flow prune`       | Delete finished execution records (`--flow`, `--status`, `--before`, `--dry-run`, `--yes`, `--json`) |
| `flow resume <id>` | Re-dispatch a timed-out, unanswered `user_intervention` step |
| `flow cancel <id>` | Cancel one queued/running execution; the daemon keeps running |
| `flow docs`        | Show flow YAML documentation                                 |
| `flow cli update`  | Update to latest release                                     |

Config dir: `~/.config/flow/` (override: set `XDG_CONFIG_HOME`, the folder holds `flow/`; the CLI, the daemon and the background updater all read it). Auto-updates in background on every invocation.

**Project names**: `flow show` and `flow history` print an execution's project as `name (id)`; a soft-deleted project as `name (id, removed)`; an id the registry never knew (or an unreadable registry) as the bare id.

**Qualified ids**: `flow show`, `flow history --id`, `flow resume` and `flow cancel` accept `<project>/<id>` (e.g. `shop/abc12345`). The project part resolves like `-p` (name or alias, then id, then unique id prefix of 4+ characters); the id part keeps its usual rule. The execution must belong to that project, else the command fails naming both. `-p` naming another project than the id is an error; an ambient `FLOW_PROJECT` is overridden by the explicit project part. A plain `<id>` behaves as before.

**Workspace**: the record holds the HOST directory of the run's workspace (`workspaceDir`; also in `flow show --json`), so a tool can snapshot uncommitted work before a cancel. Absent while the run waits for a workspace and on older records; `flow show` prints `Workspace: <dir>`.

**Started from**: a run started with `-p`/`FLOW_PROJECT` from outside that project's folder (another project, or no project) records its origin; `flow show` prints `Started from: <origin>`. Runs started inside their project, and older records, print no such line.

**Updates wait for the daemon to have nothing to lose**: no queued step, active execution, busy worker or resumable intervention. Idle connected workers do not block an update. The check retries every 2 minutes.

If executions keep arriving, `flow cli update --drain` makes the daemon refuse new `flow run` (error `DAEMON_DRAINING`) while running executions finish, then the update applies. `flow cli update --cancel-drain` undoes it. Runs are refused rather than queued because execution state lives only in daemon memory, which a restart loses. An update does NOT restart a running daemon: it keeps running the old code until `flow stop` then `flow start`, and `flow status` prints a warning (and `stale: true` in `--json`) when its version differs from the installed one.

After `flow cli rollback` the version rolled back from is blocked: a plain `flow cli update` refuses it and says why. `flow cli update --allow-blocked` installs it anyway.

## Task CLI

Moved to its own repo: [wadeck-app/task](https://github.com/wadeck-app/task). Install: `npm install -g @wadeck-app/task-cli`.

## Development

```bash
npm run build       # build all packages
npm test            # run all tests
npm run check       # TypeScript + ESLint across monorepo
```

Test files live next to implementation (`FlowExecutor.ts` / `FlowExecutor.test.ts`).
