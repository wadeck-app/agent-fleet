import * as path from 'node:path';

import { defineModuleVitestConfig } from '../shared-common/vitest.module.config.ts';

export default defineModuleVitestConfig({
	'flow-core/graph-tree': path.resolve(__dirname, '../flow-core/src/graph/GraphTree.ts'),
	'flow-core/testing': path.resolve(__dirname, '../flow-core/src/testing/index.ts'),
	'flow-core': path.resolve(__dirname, '../flow-core/src/index.ts'),
});
