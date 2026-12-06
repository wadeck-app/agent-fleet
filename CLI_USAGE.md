# CLI Usage Guide

## fleet-task

Submits a task to the running web-backend/orchestrator from the command line.

```bash
# Build and link globally (once)
cd packages/legacy-cli
npm run build
npm link

# Submit a task
fleet-task "Implement a new feature"

# Submit a task targeting a specific flow
fleet-task "Fix bug in authentication" --flow debug-local

# Help
fleet-task --help
```

## flow projects

flow works inside a **registered project** only. Register each folder that holds a `.flow/` once: `project add "<folder>"` (`project list` shows them). `.git`, `.flow/config.yml`, `.flows/` and `.agent-fleet/` no longer make a folder a project. For this repo: `project add "C:\Workspace_Tooling\agent-fleet"`.

The project is resolved, in order, from `-p/--project <name|alias|id>`, then `FLOW_PROJECT`, then the registered folder containing the current directory (deepest wins). There is no fallback: an unknown reference or an unregistered directory is an error that lists the registered projects and the `project add` command to run, and a run outside any registered project is refused (also `flow run <file>` from an unregistered folder).

- `-p/--project` exists on `flow run`, `flow versions`, `flow history`, `flow cost` and `flow prune` (a filter, applied only when `-p`/`FLOW_PROJECT` is given). `flow show`, `flow validate`, `flow logs` take none.
- `flow run <flowId>` also reads `<registry>/projects/<project id>/flow/config/flows.yml` (same format, `includes:` relative to that file). An id found in one of the two files runs from it; an id declared in both is refused naming both files; an unreadable registry file is refused naming it.
- Flows are read from `<project folder>/.flow/flows.yml` (+ `flows-custom.yml`); hooks and plugins from the project config in the registry (`<registry>/projects/<project id>/flow/config/config.yml`; registry = `$XDG_CONFIG_HOME/project`, else `~/.config/project`). Only `plugins` and `hooks` are allowed there (an unknown or daemon-only key is an error naming the file); `.flow/config.yml` left in the repository is an error giving the `mv` command that moves it.
- The daemon serves every project and re-reads the registry on each request. If the CLI and the daemon use different registries (different `XDG_CONFIG_HOME`), the run is refused with `PROJECT_REGISTRY_MISMATCH`.
- A daemon that dies while starting (e.g. the `.flow/config.yml` error above) records why in the daemon log and in `<flow config dir>/daemon-start-error.json` (cleared by the next successful start). `flow run` and `flow start` print that cause and exit 3; other daemon commands print the real error (no stack unless `FLOW_DEBUG=1`) and `daemon not running (flow start)` when the daemon is closing or absent.
- Workers: `flow worker --project <name|alias|id>` (repeatable) or `FLOW_WORKER_PROJECTS` attach to registered projects; a folder path is refused. See `packages/flow-cli/WORKERS.md`.
- Executions record `projectId`; `flow show <execution-id>` prints `Project: name (id)`.

## flow prune

`flow prune` deletes execution records (probe runs) so they leave `flow history` and `flow cost`. At least one of `-p`, `--flow <id>` (repeatable), `--status`, `--before <ISO date>` is required. Without `--yes` (or with `--dry-run`) it only lists what it would delete.

- Only `completed` and `failed` runs are deleted; queued, running, re-queued and paused runs are `refused` (exit 0, unless `--status` asked for unfinished runs only: exit 1).
- Deleted with a record: its `<id>.paused-snapshot` and the plugin `.meta` folder it names. Kept: daemon logs, `<project>/.flow/runs/<id>.meta`.
- Safe with the daemon running: records are plain files read on demand, no index or cache.
- `--json`: `{ schema: 1, dryRun, deleted | wouldDelete: [{executionId, flowId, status, startedAt}], refused: [{executionId, reason}] }`.

## flow remote

`flow remote <machine> [--shell sh|bash|cmd|ps] [--json] <command>` runs a flow command on another machine through the `machine` CLI (`machine run <machine> --json -- "<command>"`). The target must have an allow entry for the exact command string (see the machine docs); `machine` must be on PATH.

| Remote command                                                    | Command string sent                                                        |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `status`                                                          | `flow status`                                                              |
| `history [-n N] [--offset N] [--status S] [--flow F] [--id H]`    | `flow history --json [-n N] [--offset N] [--status S] [--flow F] [--id H]` |
| `show <flowId>`                                                   | `flow show <flowId> --json`                                                |
| `versions <flowId>`                                               | `flow versions <flowId>`                                                   |
| `run <flowId[@x.y.z]> [-i k=v ...] [-p P] [--wait] [--timeout D]` | `flow run <ref> [-i k=v ...] [-p P] [--wait] [--timeout D] --json`         |

- Option order in the string is fixed (as above): allow entries match it byte-exact. `--timeout` needs `--wait`. `start`, `stop`, `prune` are refused.
- Values are checked before anything is sent and never quoted or escaped: flow id, `--flow`, `-p`, input value `[A-Za-z0-9_][A-Za-z0-9_.-]*` (64 chars max, no `..`); input key `[A-Za-z0-9_-]`; `-n`, `--offset` int 0..2147483647; `--status` completed|failed|running|queued; `--id` `[0-9a-f]{1,64}`; version `x.y.z`; `--timeout` `<digits>s|m|h|d` up to 365d. The string is at most 2048 characters.
- Output: remote stdout on stdout; a non-zero remote exit code is returned as is (stderr printed). Output above 1 MiB is cut and the command stopped: the call fails (page with `history -n 20 --offset 0`, or filter). `--json` prints the `machine run --json` document unchanged.
- A command the target does not allow is refused (`refused:not-allowed`) and shows in the target's requests: after approval, run it again.
- Exit codes: remote exit code, 2 usage or validation, 1 any other failure (refusal, timeout, unreachable, unreadable answer: raw text printed).
- A pinned `id@x.y.z` or `-i` value cannot be covered by a typed machine parameter (no `@` or free-text type): allow those commands as exact entries.
- `flow remote manifest [--project <name>]` prints ONE JSON manifest (stdout only) of these commands as exact entries and typed templates, for `machine batch-allow` (one signed card instead of one held request per call): `flow remote manifest --project todo | machine batch-allow <target> --manifest - --shell sh --why "flow remote"` (`--check` validates only). Option combinations not listed there (`-i`, `--id`, pinned `id@x.y.z`) need their own entries. `--project` adds the exact entry of the sandbox image build (`flow run "$(npm root -g)/@wadeck-app/flow-cli/sandbox-image/build-sandbox-image.yml" -p <name>`), which holds a shell substitution and cannot be a typed template; without it stderr says the entry is left out.

## Starting the stack

```bash
# Full stack (web-backend embedding orchestrator)
npm run dev

# Worker (separate terminal)
npm run worker:flow
```
