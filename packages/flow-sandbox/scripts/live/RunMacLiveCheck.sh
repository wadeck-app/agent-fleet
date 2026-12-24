#!/bin/sh
# Runs PluginLiveCheck.mjs on macOS from a non-interactive shell (for example `machine run`), where PATH has no node and no aws.
# Usage: sh packages/flow-sandbox/scripts/live/RunMacLiveCheck.sh <aws-profile>
# Needs: a node under ~/.nvm/versions/node, aws in ~/.local/bin, sbx in ~/.local/sbx/bin, npm ci done in the repository.
# Creates one real sandbox and makes one real Bedrock call (see the header of PluginLiveCheck.mjs). Exit code = the one of PluginLiveCheck.
set -eu

profile="${1:-}"
if [ -z "$profile" ]; then
	echo "RunMacLiveCheck: missing AWS profile. Usage: sh $0 <aws-profile> (list them with: aws configure list-profiles)" >&2
	exit 2
fi

repository="$(cd "$(dirname "$0")/../../../.." && pwd)"
node_bin="$(ls -d "$HOME"/.nvm/versions/node/*/bin | tail -n 1)"
if [ ! -x "$node_bin/node" ]; then
	echo "RunMacLiveCheck: no node under $HOME/.nvm/versions/node. Install one with nvm." >&2
	exit 2
fi
if [ ! -d "$repository/node_modules" ]; then
	echo "RunMacLiveCheck: no node_modules in $repository. Run npm ci there first." >&2
	exit 2
fi

if [ ! -f "$repository/node_modules/flow-core/dist/index.js" ]; then
	echo "RunMacLiveCheck: flow-core is not built ($repository/node_modules/flow-core/dist/index.js missing); the isolated daemon cannot start. Build the workspaces first: npm run build (in $repository)." >&2
	exit 2
fi

PATH="$node_bin:$HOME/.local/bin:$HOME/.local/sbx/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export PATH
SBX_LIVE=1
PLUGIN_PROFILE="$profile"
export SBX_LIVE PLUGIN_PROFILE

cd "$repository"
exec node --import tsx packages/flow-sandbox/scripts/live/PluginLiveCheck.mjs
