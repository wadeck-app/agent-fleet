import * as path from 'node:path';

import { defineNodePackageVitestConfig } from '../shared-common/vitest.shared.config.ts';

export default defineNodePackageVitestConfig({
	'shared-orch-worker': path.resolve(__dirname, '../shared-orch-worker/src'),
	'shared-cli': path.resolve(__dirname, '../node_modules/@wadeck-app/shared-cli'),
	'flow-engine/test-utils': path.resolve(__dirname, 'src/test-utils'),
	'flow-engine': path.resolve(__dirname, '.'),
});
