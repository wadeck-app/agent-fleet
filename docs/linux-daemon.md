# Flow daemon on a headless Linux box

Status: written from the code, **not run on Linux yet** (see [Untested](#untested)).

## Install

- Node >= 24 and `procps` (`pgrep`, used to kill step process trees) on the box.
- `~/.npmrc` with the GitHub Packages scope and a token with `read:packages`:

    ```
    @wadeck-app:registry=https://npm.pkg.github.com/
    //npm.pkg.github.com/:_authToken=<token>
    ```

- `npm install -g @wadeck-app/flow-cli`, then `flow --version`.
- Script steps: write `shell: bash` explicitly (validation suggests it when missing; allowed values `bash`, `cmd`, `pwsh`).

## What the daemon does by itself

| Behaviour    | Detail                                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flow start` | Starts the daemon in its own session (`detached`) and **returns** once the port file exists; closing the ssh session does not stop it. Exit 3 + cause when it does not come up. |
| `flow run`   | Starts the daemon when none answers (same code path as `flow start`).                                                                                                           |
| Idle stop    | The daemon exits on its own when nothing is queued or running. The next `flow run` / `flow start` starts a new one.                                                             |
| Keep alive   | `FLOW_DAEMON_NO_IDLE_STOP=1` in the daemon's environment: it then stops only on `flow stop`, an update or a signal.                                                             |
| Foreground   | `FLOW_DAEMON_MODE=1 flow` runs the daemon in the foreground (no detach, logs on stderr). If a live daemon already answers it yields and exits 0.                                |
| Files        | `~/.config/flow/` (port file, `logs/`, `daemon-start.stderr`); `flow logs` tails the log.                                                                                       |

## Start at boot: systemd user unit

`flow start` backgrounds itself and exits, so a boot unit should run the daemon in the foreground (`Type=simple`) and let systemd supervise it.

`~/.config/systemd/user/flow-daemon.service`:

```ini
[Unit]
Description=flow daemon

[Service]
Type=simple
# Absolute path of `command -v flow`; the user manager has a minimal PATH.
ExecStart=/usr/local/bin/flow
Environment=FLOW_DAEMON_MODE=1
# Without it the daemon exits when idle and, being a clean exit, is not restarted.
Environment=FLOW_DAEMON_NO_IDLE_STOP=1
# Needed if `node` is not in /usr/bin (nvm, fnm: the shim looks `node` up in PATH), or `aws` is not (sandbox source: ~/.local/bin).
# It replaces the whole PATH: keep /usr/bin (`systemd-inhibit`).
# Environment=PATH=/home/<user>/.local/bin:/home/<user>/.nvm/versions/node/<version>/bin:/usr/local/bin:/usr/bin:/bin
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

```bash
# Start the user manager at boot without a login session.
sudo loginctl enable-linger "$USER"
systemctl --user daemon-reload
systemctl --user enable --now flow-daemon
```

- Check: `systemctl --user status flow-daemon`, `journalctl --user -u flow-daemon`, `flow status` (`[flow] running  pid=...`).
- Stop: `systemctl --user stop flow-daemon` (or `flow stop`; with `Restart=on-failure` a `flow stop` ending in exit 0 is not restarted). Disable at boot: `systemctl --user disable flow-daemon`.
- With the unit active, `flow run` finds the live daemon and starts none.
- A sandbox source runs `aws configure export-credentials` before each model step: without `aws` in the daemon's PATH the step stays queued (`flow logs`: `Step <id> stays queued: ... The AWS CLI ("aws") cannot be started on the host`) until it fails after `worker.notReadyMaxWaitSeconds` (900 s). Add a drop-in, not an edit of the unit: `systemctl --user edit flow-daemon` with `[Service]` and `Environment=PATH=...`, then `systemctl --user restart flow-daemon`. The unit file is the one `systemctl --user show -p FragmentPath flow-daemon` prints.

Alternative without a unit file: `FLOW_DAEMON_NO_IDLE_STOP=1 flow start` in a login session (survives the logout, not a reboot).

## Do not suspend during a run

A box with an idle-suspend timer can suspend in the middle of a model run (low CPU). On by default; opt out, in the unit:

```ini
Environment=FLOW_DAEMON_INHIBIT_SLEEP=0
```

- While at least one run is active, the daemon holds a logind sleep inhibitor (`systemd-inhibit --what=sleep ... tail --pid=<daemon> -f /dev/null`); it is released when none is. A run counts until its workers acknowledged `run_end` (or the ack timeout expired).
- macOS: the same hold is `/usr/bin/caffeinate -s -w <daemon pid>`. `-s` works on AC power only: on battery the Mac may still sleep (logged once at the first hold).
- Paused runs do not hold it.
- Check: `systemd-inhibit --list` shows a `flow` entry (`flow: <n> active execution(s)`) while a run is active.
- Needs systemd-logind and `systemd-inhibit` in the daemon's `PATH`. If it cannot start, the daemon logs an error (`flow logs`) and runs on without it; it retries at the next idle-to-running transition only.
- Accepted values: `0` (off, logged at start), `1` or unset (on). Any other value is logged as an error at start and leaves it off. On a platform other than Linux and macOS it is off, with an error line at start (set `0` to silence it).

## Untested

No Linux box was available when this was written. To check on the box:

```bash
flow start; flow status                      # running, pid
ps -o pid,pgid,sid,cmd -p "$(flow --pid | cut -d= -f2)"   # pgid == pid: own group
exit                                         # log out of ssh, log back in
flow status                                  # still running?
systemctl --user enable --now flow-daemon; systemctl --user status flow-daemon
sudo reboot                                  # then, without logging in interactively first:
ssh <box> flow status                        # running?
```

Not known: whether the shim (`flow`, `bin/flow.js`, a node process that waits for its node child; it installs no signal handler, so it does not forward SIGTERM) leaves the daemon running when it is itself terminated by `systemctl stop` (systemd also signals the whole cgroup, so the daemon should end either way), and the exit code of the foreground daemon after `flow stop`.
