#!/bin/sh
# Renews the AWS SSO session of a profile on macOS from a non-interactive shell (for example `machine run`), with the auto-aws-sso tool
# already installed on the Mac (headless browser, its own credentials file). It only runs `--if-expired`: a valid session is left alone.
# Usage: sh packages/flow-sandbox/scripts/live/RunMacSsoRefresh.sh <aws-profile>
# Needs: ~/Workspaces/auto-aws-sso, ~/.auto-aws-sso/browser-profile and credentials.json (made by the tool's own setup), aws and agent-browser installed.
# Exit code = the one of auto-aws-sso (0 logged in or still valid, 1 failure, 2 timeout or usage).
set -eu

profile="${1:-}"
if [ -z "$profile" ]; then
	echo "RunMacSsoRefresh: missing AWS profile. Usage: sh $0 <aws-profile> (list them with: aws configure list-profiles)" >&2
	exit 2
fi

node_bin="$(ls -d "$HOME"/.nvm/versions/node/*/bin | tail -n 1)"
tool="$HOME/Workspaces/auto-aws-sso/auto-aws-sso.mjs"
if [ ! -x "$node_bin/node" ]; then
	echo "RunMacSsoRefresh: no node under $HOME/.nvm/versions/node. Install one with nvm." >&2
	exit 2
fi
if [ ! -f "$tool" ]; then
	echo "RunMacSsoRefresh: $tool not found. Clone auto-aws-sso there." >&2
	exit 2
fi

PATH="$node_bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export PATH

exec node "$tool" --profile "$profile" --browser-profile "$HOME/.auto-aws-sso/browser-profile" --if-expired
