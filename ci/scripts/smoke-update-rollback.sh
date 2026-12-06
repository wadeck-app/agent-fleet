#!/usr/bin/env bash
# Smoke test of `flow cli update` and `flow cli rollback` on the GLOBAL install of a CI runner (never run it on a developer machine).
#
# Usage: bash smoke-update-rollback.sh <published version under test>
#
# Sequence: install the published version that precedes the one under test, check it, `flow cli update` (the background updater of that
# older build installs a newer one), check the state record, `flow cli rollback`, check that the older version is back and that the
# version rolled back from is blocked. Every failure is loud (exit 1 with the reason).
#
# The daemon files go to XDG_CONFIG_HOME (set by the caller to a folder of the runner temp directory); no daemon is started here.
set -euo pipefail

NEW="${1:?usage: smoke-update-rollback.sh <published version under test>}"
PKG="@wadeck-app/flow-cli"

fail() {
  echo "::error::smoke-update-rollback: $*" >&2
  exit 1
}

: "${XDG_CONFIG_HOME:?XDG_CONFIG_HOME must point to a folder of the runner temp directory}"
STATE="$XDG_CONFIG_HOME/flow/update-state.json"
BLOCKED="$XDG_CONFIG_HOME/flow/blocked-versions.json"

# The published version just before the one under test (npm lists versions in publish order).
versions="$(npm view "$PKG" versions --json)"
OLD="$(printf '%s' "$versions" | node -p "const v = JSON.parse(require('fs').readFileSync(0, 'utf8')); const i = v.indexOf(process.argv[1]); i > 0 ? v[i - 1] : ''" "$NEW")"
[ -n "$OLD" ] || fail "no published version precedes $NEW (npm view versions: $versions)"
echo "older version: $OLD, version under test: $NEW"

npm install -g "$PKG@$OLD"
out="$(flow --version)"
[ "$out" = "$OLD" ] || fail "after installing $OLD, flow --version printed '$out'"

# The updater of the older build installs the latest published version (not necessarily $NEW if another build was published meanwhile).
flow cli update
[ -f "$STATE" ] || fail "flow cli update left no $STATE (the updater and the CLI must read the same config folder)"
echo "update-state.json after the update:"
cat "$STATE"
grep -q '"status": *"success"' "$STATE" || fail "update-state.json has no status success"
grep -q "\"previousVersion\": *\"$OLD\"" "$STATE" || fail "update-state.json previousVersion is not $OLD"

updated="$(flow --version)"
[ "$updated" != "$OLD" ] || fail "flow --version is still $OLD after flow cli update"
echo "updated to $updated"

# Any command already ran above: the notice must not have consumed the record (this is what made rollback impossible before).
[ -f "$STATE" ] || fail "update-state.json was deleted by a command that ran after the update: flow cli rollback cannot work"

flow cli rollback
back="$(flow --version)"
[ "$back" = "$OLD" ] || fail "after flow cli rollback, flow --version printed '$back', expected $OLD"
[ -f "$BLOCKED" ] || fail "flow cli rollback wrote no $BLOCKED: the background updater would install $updated again"
grep -q "$updated" "$BLOCKED" || fail "$BLOCKED does not name $updated: $(cat "$BLOCKED")"
echo "smoke-update-rollback: ok ($OLD -> $updated -> $OLD, $updated blocked)"
