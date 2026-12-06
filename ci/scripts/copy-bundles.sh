#!/usr/bin/env bash
# Copies the esbuild bundles into the dist package (no native file to copy any more).
# Usage: bash ci/scripts/copy-bundles.sh
set -euo pipefail

cp packages/flow-cli/dist-bundle/flow.cjs          packages/flow-cli-dist/flow.cjs
cp packages/flow-cli/dist-bundle/worker.cjs        packages/flow-cli-dist/worker.cjs
cp packages/flow-cli/dist-bundle/flow-updater.cjs  packages/flow-cli-dist/flow-updater.cjs
# The worker launches it for every model step and resolves it next to worker.cjs.
cp packages/flow-cli/dist-bundle/mcp-server.cjs    packages/flow-cli-dist/mcp-server.cjs
# The packaged app-modules (manifest.json, backend, views) the daemon registers with app-core.
# Folder names must match src/daemon/AppModules.ts.
cp -r packages/flow-cli/dist-bundle/app-module                packages/flow-cli-dist/app-module
cp -r packages/flow-cli/dist-bundle/app-module-flow-chart     packages/flow-cli-dist/app-module-flow-chart
# The sandbox plugin (flow-sandbox "npm run bundle"): the folder is the value of --plugins-dir, it holds plugin-sandbox/.
cp -r packages/flow-sandbox/dist-plugin                       packages/flow-cli-dist/sandbox-plugin
echo "flow bundles copied"
