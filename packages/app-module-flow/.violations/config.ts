import type { ViolationsConfig } from '@wadeck-app/violations-rules';

// Rules of dsl-renderer for the three layers of an app (views, business components in src/dsl-components, forks in src/dsl-forks).
export default {
	rules: {
		'@wadeck-app/dsl-renderer/violations/no-styling-in-business': true,
		'@wadeck-app/dsl-renderer/violations/fork-contract': true,
		'@wadeck-app/dsl-renderer/violations/no-duplicate-of-dsl-ui': true,
		'@wadeck-app/dsl-renderer/violations/fork-budget': true,
		'@wadeck-app/dsl-renderer/violations/fork-native-controls': true,
		'@wadeck-app/dsl-renderer/violations/fork-draws-something': true,
		'@wadeck-app/dsl-renderer/violations/no-handwritten-css': true,
		'@wadeck-app/dsl-renderer/violations/no-look-pinning-tests': true,
		'@wadeck-app/dsl-renderer/violations/component-size': true,
	},
} satisfies ViolationsConfig;
