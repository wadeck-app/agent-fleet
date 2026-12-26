# flow distribute (replicated commands)

Worker registration is a command of `machine distribute`: one ordered log, applied on every machine by the alias `<@flow-apply>`. Flow keeps no transport; only `src/distribute/` reads `MACHINE_LOG_*` (guard test `NoMachineLogOutsideDistribute.test.ts`).

## Commands

| Command | Role |
| --- | --- |
| `flow worker apply register\|unregister --machine <name> --at <iso> --schema <n> --entry <id> [--stdin]` | Generic pure applier of the worker directory. Knows no transport. |
| `flow distribute apply register\|unregister --machine <name> --schema <n> [--stdin]` | What the alias expands to. Maps `MACHINE_LOG_PROPOSAL_ID` to `--entry` and `MACHINE_LOG_AT` to `--at`, then calls the applier. Run by `machine`, never by hand. |
| `flow distribute aliases [--json] [--node <p>] [--bin <p>]` | Text of the alias for this machine. |
| `flow distribute allow-set` | Batch-allow manifest v1 (JSON). |
| `flow distribute check [--signed <text>]` | Alias usable on this machine; `--signed` detects a stale signed alias. Exit 1 on any problem. |

Replicated command texts (the alias already ends with `distribute apply`):

- `<@flow-apply> register --machine <name> --schema 1 --stdin` (body on stdin: `{"version": "...", "flows": [{"flow": "...", "project": "..."}]}`, 4 KiB at most)
- `<@flow-apply> unregister --machine <name> --schema 1`

Exit codes of `apply`: 0 done (also "nothing to do"), 10 refused (same verdict everywhere), 75 unsupported schema, other failed. The generic applier uses 3 refused, 4 unsupported.

`--machine` must equal the authenticated proposer: a machine registers only itself, so `requests.workerName` must be its name in `machine`.

## Alias text

`<node> <npm root -g>/@wadeck-app/flow-cli/bin/flow.js distribute apply`, forward slashes, fixed words from `[A-Za-z0-9._/:@+-]`, 512 characters at most. Example: `C:/App/nodejs/node.exe C:/App/nodejs/node_modules/@wadeck-app/flow-cli/bin/flow.js distribute apply`.

- A path with a space (`Program Files`) or `~` cannot be signed: `aliases` reports it with a fix (`--node` / `--bin` through a link).
- A path holding a version warns: the signed alias goes stale at the next upgrade.
- A source checkout has no global bin: `aliases` fails with a fix.

## Admin steps (each machine that runs a worker or reads the directory)

1. `flow distribute check` (exit 0).
2. Sign the alias: `flow distribute aliases`, then `machine admin alias ...` with name `flow-apply` (the name `flow` is already signed on some machines for other entries) and that text (same procedure as the queue alias).
3. Allow the commands on each peer: `flow distribute allow-set | machine batch-allow <peer> --manifest -`, then the `machine admin ...` approval as in the queue doc.
4. Worker: `requests.enabled: true` and `requests.workerName: <machine name>`.

After an upgrade that moves the bin path, run `flow distribute check --signed "<signed text>"` and sign again.

## Proposal side

- `DistributeRegistrationBroadcast` runs `machine distribute --stdin -- <@flow-apply> register ...` only when the content changed since the last accepted proposal (`<requests dir>/worker-announcement.state`).
- `machine` exit 0 (done or queued) is accepted; exit 1 is logged with cause and fix and retried at the next poll.
- A graceful daemon stop proposes the unregister (best effort, logged); the saved state is cleared so the next start registers again.

## Upgrade rule

Update flow on EVERY machine before any machine proposes a higher `--schema`. A machine on an older flow answers 75 and the entry stays in the log until it is updated (`flow cli update`).

## Convergence

Per machine the newest `--at` wins; the rules are in `flow-worker-directory.md`. Replaying the entries in any order gives the same directory (tests: `WorkerRegistrationApplier.test.ts`).
