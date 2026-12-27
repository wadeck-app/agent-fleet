# sandbox-image

The sandbox image: reference and id validation, the build plan, the recipe test, and the plugin bundler.

- `DockerImageId.ts`: The id of a built image, and the check that the archive handed to `sbx template load` holds that very image.
- `ImageBuildPlan.ts`: The commands `image/build-image.mjs` runs in the builder sandbox, as ARGUMENT LISTS (no shell, no quoting): the paths come from the host temp directory, whose name contains the user name, and a...
- `ImageRecipe.test.ts`: The image recipe (image/) stays consistent with the build plan.
- `ImageReference.ts`: The image of a sandbox, as the package accepts it: `repository:tag` (registry and namespace allowed, a registry port allowed) or `repository@digest`.
- `PluginBundler.ts`: Builds the sandbox plugin artifact (see plugin/plugin.config.js), the one thing a user needs on the daemon's machine: <out>/plugin-sandbox/package.json {"type": "module"}: the plugin is an ES...
