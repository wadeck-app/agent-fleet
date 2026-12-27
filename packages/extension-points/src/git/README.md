# git

Hardened git: the argument and environment builder that neutralises repository-written config, and the filter-driver listing.

- `HardenedGit.ts`: The fsmonitor command is the proven vector: git runs it on `status` and on most commands that refresh the index.
- `HardenedGitFilters.ts`: Pure configuration read (executes nothing).
