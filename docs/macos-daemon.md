# macOS daemon

A process started over ssh lives in the launchd `Background` session, where sbx cannot read the Docker credentials. The daemon must run in `Aqua`.

| Where `flow start` / `flow run` runs (`launchctl managername`) | Behaviour |
| --- | --- |
| `Aqua` | Spawns the daemon directly. Installs nothing. |
| Anything else (ssh: `Background`) | Installs the LaunchAgent (once), loads it, `launchctl kickstart`s it. Never spawns. |

## LaunchAgent

- Label `com.wadeck-app.flow-daemon`, plist `~/Library/LaunchAgents/com.wadeck-app.flow-daemon.plist`.
- `RunAtLoad` and `KeepAlive`: launchd restarts the daemon after any exit.
- Runs `node <flow bundle>` in the home directory with `FLOW_DAEMON_MODE=1`, plus `PATH` and `XDG_CONFIG_HOME` when set at install time. Logs: `<config>/flow/logs/launchd-agent.{out,err}.log`.
- Creating or changing the plist is announced on stderr and in the daemon log, with the path and the removal command.
- Needs a logged-in graphical session; otherwise `launchctl bootstrap` fails and the error says so.
- Refused when `HOME` differs from the account home (launchd is shared by every `HOME`).

## Commands

| Command | Effect |
| --- | --- |
| `flow stop` | Quits the daemon, then `launchctl bootout` so launchd does not restart it. The plist stays: `flow start` or the next graphical login loads it again. |
| `flow status` | Shows `supervised by launchd agent com.wadeck-app.flow-daemon` (text and `--json` `supervisedBy`) when the plist exists and the agent is loaded. |
| `flow daemon uninstall-agent` | `launchctl bootout` and deletes the plist. |

All `launchctl` calls are in `packages/flow-cli/src/daemon/MacLaunchAgent.ts` (`managername`, `print`, `bootstrap`, `kickstart`, `bootout`). flow never runs `orch` (guard: `NoOrchCommand.test.ts`).
