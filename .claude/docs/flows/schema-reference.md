# Flow Schema Reference

Complete field-by-field documentation for Flow definitions, based on the TypeScript types in `packages/flow-engine/src/types.ts`.

**Table of Contents**

1. [Flow-Level Properties](#flow-level-properties)
2. [Workspace Configuration](#workspace-configuration)
3. [Input Definitions](#input-definitions)
4. [Step Types Overview](#step-types-overview)
5. [Model Steps](#model-steps)
6. [Script Steps](#script-steps)
7. [SubFlow Steps](#subflow-steps)
8. [User Intervention Steps](#user-intervention-steps)
9. [Common Step Properties](#common-step-properties)
10. [Output Extraction](#output-extraction)
11. [Template Syntax](#template-syntax)
12. [Conditional Execution](#conditional-execution)
13. [Feedback Loops](#feedback-loops)
14. [Status Transitions](#status-transitions)
15. [Lifecycle Hooks](#lifecycle-hooks)

---

## Flow-Level Properties

### FlowDefinition

The root object that defines a complete flow.

#### `id`

- **Type**: `string`
- **Required**: Yes
- **Description**: Unique identifier for the flow across the entire system
- **Validation**: Must be unique, kebab-case recommended
- **Example**: `"simple-implement"`, `"test-diamond"`
- **Common Mistakes**: Using duplicate IDs across flows
- **Related Fields**: Referenced by `SubFlowStep.flowId`

#### `version`

- **Type**: `string`
- **Required**: Yes
- **Description**: Semantic version for the flow definition
- **Format**: `"major.minor.patch"` (e.g., `"1.0.0"`)
- **Example**: `"1.0.0"`, `"2.1.3"`
- **Common Mistakes**: Not updating version when changing flow logic
- **Related Fields**: Used for flow metadata and tracking

#### `name`

- **Type**: `string`
- **Required**: Yes
- **Description**: Human-readable display name for the flow
- **Example**: `"Simple Implementation"`, `"Test: Diamond Pattern"`
- **Common Mistakes**: Using technical IDs instead of descriptive names
- **Related Fields**: Displayed in UI alongside `description`

#### `description`

- **Type**: `string`
- **Required**: Yes
- **Description**: Brief explanation of what the flow does
- **Example**: `"Ask Claude to implement something"`, `"Tests fork-join with diamond shape"`
- **Common Mistakes**: Leaving empty or too vague descriptions
- **Related Fields**: Displayed in flow selection UI

#### `workspace`

- **Type**: provider name, or `{ provider, ...options }` (see [Workspace Configuration](#workspace-configuration))
- **Required**: Yes (a flow without it is refused)
- **Description**: Where the steps run: `in-place`, `readonly`, `worktree` or `pool`
- **Example**: `workspace: in-place`
- **Common Mistakes**: Writing the removed `mode`/`gitStrategy`/`reusePolicy` block; a `worktree` `baseDir` inside the project
- **Related Fields**: Affects `SubFlowStep.workspaceStrategy`

#### `inputs`

- **Type**: `Record<string, InputSpec>`
- **Required**: Yes (can be empty object `{}`)
- **Description**: Input variables expected from tasks, either shorthand (type string) or extended format
- **Example**:
    ```yaml
    inputs:
        task: string
        number: { type: number, required: true, description: 'Input value' }
        optional: { type: string, default: 'default-value' }
    ```
- **Common Mistakes**: Not declaring inputs used in templates, missing required flags
- **Related Fields**: Referenced via `${{ inputs.variableName }}` in templates

#### `steps`

- **Type**: `FlowStep[]`
- **Required**: Yes (minimum 1 step)
- **Description**: Array of steps to execute in the flow
- **Example**: See [Step Types Overview](#step-types-overview)
- **Common Mistakes**: Circular dependencies, missing `depends` declarations
- **Related Fields**: Steps reference each other via `depends` and `onFailure.goto`

#### `statusTransitions`

- **Type**: [`StatusTransitions`](#status-transitions) (optional)
- **Required**: No
- **Default**: `{ onSuccess: "review", onFailure: "changes_requested" }`
- **Description**: Task status to set when flow completes
- **Not applied by the current daemon**: the field is validated and shown (`flow show`), but nothing in flow-cli applies it (only the legacy worker did). A task status change must be done by whoever starts the run, from the `flow.execution.completed` event.
- **Example**:
    ```yaml
    statusTransitions:
        onSuccess: approved
        onFailure: todo
    ```
- **Common Mistakes**: Not setting appropriate status for automated flows
- **Related Fields**: Uses `TaskStatus` enum values

#### `requires`

- **Type**: `string[]` (optional; also valid on each step, see [Common Step Properties](#common-step-properties))
- **Required**: No
- **Description**: Guarantees every worker running the flow must provide.
- **Syntax**: keyword (`sandbox`) or `key=value` (`fs=confined`); letters, digits, `.`, `_`, `-`. Every entry must hold (AND), compared by equality: no `a|b`, no ranges.
- **Merge**: a step adds its own entries to the flow's. Steps injected into the run inherit the flow's `requires`.
- **Guarantees come from the worker source**, not from worker labels.
- **`workerType` was removed**: a flow or step that sets it is refused (`flow validate` and run start; a stored version too). Write `requires: [sandbox]` or a [`profile`](#profile). See `flow worker source list` for the sources.
- **Requirement-only sources**: a source that declares `guarantees` never receives a step that requires nothing; it serves only steps whose requirements it fully guarantees, and its workers do not count against `queue.concurrency`.
- **Checks**: `flow validate` offline is syntax-only (an unknown key is accepted). The daemon checks the key at run start, listing the declared guarantees.
- **Workspace kind**: a source may declare the `workspace:` kinds it accepts (`workspaces`). If every source that can provide a run's requirements refuses the flow's kind, the daemon refuses the run when it starts, before any workspace is allocated (`WORKSPACE_KIND_NOT_ACCEPTED`: change `workspace:` or drop the requirement). `flow validate` offline cannot check it (no worker knowledge). See `packages/flow-cli/WORKERS.md`.
- **Unmet at run time**: the step waits `worker.boundStepWaitSeconds`, then fails. It fails at once when no declared source provides the guarantee.
- **Example**:
    ```yaml
    requires: [sandbox, fs=confined]
    steps:
        - type: script
          id: build
          name: Build
          requires: [env=clean]
          script: npm run build
    ```

#### `profile`

- **Type**: `string` (optional; also valid on each step)
- **Description**: A named set of requirements, added (union, AND) to the `requires` of the same scope. Flow level: every step, injected ones included. Step level: that step.
- **Built-in profiles**:

    | Name             | Expands to                                 |
    | ---------------- | ------------------------------------------ |
    | `agent`          | `fs=confined`, `env=clean`                 |
    | `inspect`        | `agent` + `fs=readonly-enforced`           |
    | `untrusted-code` | `agent` + `ports=private`                  |
    | `hermetic-test`  | `untrusted-code` + `clean=run`             |

- **Checks**: an unknown name is a validation error (offline too) with `Did you mean` and the known names. Whether a worker source guarantees the expansion is checked at run start: a profile no declared source can meet refuses the run, naming the missing guarantees. The sandbox plugin declares everything the four profiles need, `fs=readonly-enforced` included (the workspace is then a `:ro` secondary mount, the run's `.meta` the writable primary). `net=filtered` is in no profile (no source declares it).
- **Resolution**: expanded when the run is accepted and stored in the execution record; a resume uses the stored set. `flow show` prints the profile and its expansion.
- **Implicit for model steps**: when at least one declared worker source that serves the project of the run guarantees all of `agent` (non-empty `guarantees` in its manifest; a source serves every project unless its entry has a `projects` option, then only the listed ones), every `model` step (injected ones too) implicitly requires `agent`, on top of its own `requires`/`profile`. No opt-out while such a source exists: the step runs confined, or waits and fails with the usual requirement message. Script steps of the flow get only what they declare; a step injected while the flow runs (`inject_steps`, any type, script included) gets the implicit set too, so code the agent adds stays in the sandbox (only when the record holds an implicit set). When no source covers `agent` for the project of the run (a source guaranteeing only part of it, or serving only other projects, does not count), model steps route as before and `flow run` prints one stderr warning per model step (`model step <id> runs unconfined: ...`, naming the sources that serve other projects when there are; not with `--quiet` or `--json`). Decided when the run is accepted, stored in the execution record, never re-evaluated on resume. `flow validate` and `flow show <file>` cannot know the machine and say nothing about it; `flow show <execution>` prints `Requires: ... (implicit for model steps)`.
- **Example**:
    ```yaml
    profile: agent
    steps:
        - type: script
          id: test
          name: Test
          profile: hermetic-test
          script: npm test
    ```

#### `hooks`

- **Type**: [`FlowHooks`](#lifecycle-hooks) (optional)
- **Required**: No
- **Description**: Lifecycle commands to execute at flow start/complete/error
- **Example**: See [Lifecycle Hooks](#lifecycle-hooks)
- **Common Mistakes**: Using blocking commands that never complete
- **Related Fields**: All hooks receive flow execution context

---

## Workspace Configuration

`workspace` says where the steps of a run execute. It is REQUIRED: a flow without it is refused at validation, with the providers and an example.

```yaml
workspace: in-place # a provider name
workspace: { provider: pool, dir: D:/pool, prefix: repo-ws-, count: 4 } # a provider and its options
```

A name that is not built in refers to an instance of the user config (`plugins.instances.<name>`). Options are checked by the provider: an unknown option is an error that lists the accepted ones.

| Provider   | Folder                                                                     | Exclusive | Options                                                                  |
| ---------- | -------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------ |
| `in-place` | The project folder (or `dir`), shared with whoever else works there        | No        | `dir`                                                                    |
| `readonly` | Same folder, flagged read-only (advisory)                                  | No        | `dir`                                                                    |
| `worktree` | A new git worktree and branch per run, removed at the end                  | Yes       | `baseDir` (required), `prefix`                                           |
| `pool`     | One free slot of a set of prepared folders, claimed for the run, never deleted | Yes   | `dir` + `prefix` + `count`, or `slots`; `requireClean`                   |

Relative paths in options are relative to the PROJECT folder, never to the working directory of the daemon. Each run gets its own `outputs` folder: `<project>/.flow/runs/<executionId>.meta` for `in-place`, `readonly` and `pool`.

### `in-place`

- Runs in the project folder as it is. Warns in the execution log when the folder is not a git repository or has uncommitted changes.
- `dir`: another existing folder. Not a drive root, not a system folder, not a link or junction.

### `readonly`

- Conveys intent, enforces nothing. Model steps without `tools` get `read`, `glob`, `grep` and a prompt note; every command gets `GIT_OPTIONAL_LOCKS=0`; `workspaceReadOnly: true` is in the execution context.
- A model step declaring `write`, `edit` or `bash` makes the flow invalid (`WORKSPACE_READONLY_CONFLICT`), naming the step. Remove those tools or use another provider.
- Not guaranteed: script steps and a `bash` tool can still write; the sandbox mounts stay writable; another flow may write the same folder while this one reads.
- Point it at a folder no flow writes to (typically `main`), and keep writers on `worktree` or `pool`.

### `worktree`

- `baseDir` must be OUTSIDE the project (the project is itself a worktree): `../worktrees`, not `.flow/`. Branch and folder: `<prefix><executionId>` (`prefix`: letters, digits, `.`, `_`, `-`).
- A failed git command refuses the run with the git message; it never continues in an empty directory.
- The branch starts at the `HEAD` of the project folder when the run starts: only committed files exist in the worktree (uncommitted or untracked files of the project are absent).
- At the end of the run the worktree folder is removed (`git worktree remove --force`) and the branch is kept; delete merged branches yourself.
- A worktree has a `.git` FILE: git does not work inside the sandbox. Use a pool of clones for sandboxed runs.

### `pool`

- Slots: `<dir>/<prefix>1` .. `<dir>/<prefix><count>` (`count` 1 to 1000), or the folders of `slots` (relative to the project folder). Every slot must exist: the provider never creates, synchronizes or deletes one.
- Claim: a run takes the first free slot, in order. A claim is the folder `<dir>/.flow-pool/<slot>.claim` with a `claim.json` (execution, flow, pid, daemon).
- No free slot: the run WAITS. It is recorded as `queued` with the reason (`flow history`, `flow show`), has no scheduler, worker or concurrency permit, and counts as work in flight (the daemon does not exit or restart for an update). It starts in arrival order when a slot is released, no timeout. The log repeats the reason (slots claimed, by whom) every minute. `flow cancel <executionId>` ends the wait.
- After a daemon restart a waiting run is started again from the definition it was accepted with (never failed as interrupted).
- A claim whose holder is gone is taken over: execution unknown to the running daemon, dead process, pid reused by another daemon, or a claim folder left empty for over 5 s. The takeover is written in the execution log. A claim of another live process is respected.
- `requireClean: true`: a slot with uncommitted changes is skipped; the run fails (naming the slots) if every slot is free but dirty. Default `false`: a dirty slot is used and reported, so that a first step can heal it.
- Make the first step bring the slot to a known state:

```yaml
workspace: { provider: pool, dir: D:/pool, prefix: repo-ws-, count: 4 }
steps:
    - id: sync
      name: Sync the slot
      type: script
      script: git fetch origin && git checkout --detach origin/main && git clean -fdx
```

- Create the pool once, by hand or script. Pointing `core.hooksPath` at an empty folder keeps an agent in one slot from planting a hook that runs elsewhere:

```bash
repo=https://example.invalid/me/repo.git # or the path of a local repository
mkdir -p D:/pool/empty-hooks
for n in 1 2 3 4; do
  git clone "$repo" "D:/pool/repo-ws-$n"
  git -C "D:/pool/repo-ws-$n" config core.hooksPath D:/pool/empty-hooks
done
```

- Sandboxed runs: a slot is mounted read/write, so the run can edit its `.git/config` and `.git/hooks`. Dedicate slots to sandboxed runs; never share them with a non-sandboxed flow or a repository you use by hand.
- The daemon's git calls that read a slot or any workspace folder (`status`, `rev-parse`, `log`, `worktree list`) run with `core.fsmonitor=false`, `core.hooksPath` pointing at a device that holds no file (`NUL` on Windows, `/dev/null` elsewhere) and `GIT_OPTIONAL_LOCKS=0`. A planted fsmonitor command or hook does not run on the host (`HardenedGit.ts` in `extension-points`).
- Before every `status`, the daemon also lists the `filter.<name>.*` drivers declared in the folder's own `.git/config` (`git config --show-scope`) and blanks their `clean`, `smudge` and `process` commands (`HardenedGitFilters.ts`); a filter planted by a sandboxed run does not run on the host. Drivers of your system and global git config (git-lfs) stay active. If the listing fails, the run is refused with the folder and the cause; nothing runs unhardened.
- The sync step of your flow is NOT covered: it runs with your privileges, outside the daemon's hardening, so `git pull`, `checkout` or `clean` in a slot runs the hooks, filters and `core.sshCommand` a previous sandboxed run planted. `-c core.hooksPath=/dev/null -c core.fsmonitor=false` is not enough (filters, `sshCommand`, `credential.helper`, `core.askPass` and the in-repo `.gitattributes` remain). Measured on git 2.45.1 / Windows (`CredentialHelperProbe.mjs`, one machine): a planted `credential.helper` ran on a plain `git fetch`, a plain `ls-remote` and a `hardenedGit` mutating fetch; `credential.<url>.helper` ran on a plain fetch only; an executable `core.askPass` ran on a plain fetch and a hardened mutating fetch. Reading calls (`status`) contact no remote and ran nothing. The daemon never runs a remote git command in a slot; the exposed commands are the ones in your own sync step. Reset the slot's git state from a trusted source first, or re-clone it:

```bash
# Inside the slot, before any other git command: drop what the sandboxed run could have written, then rebuild the config (re-apply the `core.hooksPath` of the creation script). Sketch, not run end to end; a plain re-clone is the simplest robust variant.
rm -rf .git/hooks .git/info .git/config .git/config.worktree .gitattributes
git init -q && git remote add origin "$repo"
git fetch origin && git checkout -f --detach origin/main && git clean -fdx
```
- Calls that change the repository (`worktree add/remove`, `clone`, `checkout`, `branch`) only disable `core.fsmonitor`: the hooks of your own repository (git-lfs, husky `post-checkout`) still run when a worktree or clone is created.
- This is not a boundary against a non-sandboxed run: flow runs its steps with your privileges, so such a run can change anything your account can, and git run by your own script steps is not hardened.

### Removed and deprecated

| Old                                                         | Now                                                                                   |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| No `workspace:`                                             | Error. Write one of the providers above.                                              |
| `mode: manual`                                              | Runs as `in-place` with a deprecation warning (`gitStrategy`, `reusePolicy`, `concurrencyKey` are ignored). Rewrite as `workspace: in-place`. |
| `mode: isolated` (any `gitStrategy`), `mode: shared`        | Error with a rewrite hint. Use `worktree` (new branch per run) or `pool` (prepared clones). The clone strategies `main-only`, `any`, `feature-branch` and `gitStrategy: none` are gone. |
| `workspace: none`                                           | Alias of `in-place`, with a warning.                                                  |
| `plugins.workspace` in a flow                               | Still served when the flow has no `workspace:`, with a warning. Write `workspace: <instance>` or `workspace: { provider: <name>, ... }`. |
| `plugins.workspace` in the user config as a default         | Ignored (logged at daemon start): every flow declares its own workspace.              |

Editing `workspace:` changes the definition hash: bump the flow `version`.

Folders created by earlier versions under `<project>/.flow/workspaces` are still pruned by `workspace.retainDays` and `workspace.maxWorkspaces` of the daemon config; nothing creates new ones.

---

## Input Definitions

### InputSpec

Inputs can be declared in two formats: shorthand (type string) or extended (object with metadata).

#### Shorthand Format

- **Type**: `VariableType` (`'string'` | `'number'` | `'boolean'` | `'object'`)
- **Description**: Simple type-only declaration, input is optional with no default
- **Example**:
    ```yaml
    inputs:
        message: string
        count: number
    ```
- **Default Behavior**: `required: false`, no default value

#### Extended Format (InputDefinition)

##### `type`

- **Type**: `VariableType`
- **Required**: Yes
- **Description**: Type of the input variable
- **Valid Values**: `string`, `number`, `boolean`, `object`
- **Example**: `{ type: string }`

##### `required`

- **Type**: `boolean`
- **Required**: No
- **Default**: `false`
- **Description**: Whether this input must be provided
- **Example**:
    ```yaml
    inputs:
        taskId: { type: string, required: true }
    ```
- **Common Mistakes**: Not marking critical inputs as required

##### `default`

- **Type**: `any`
- **Required**: No
- **Description**: Default value if input is not provided
- **Example**:
    ```yaml
    inputs:
        timeout: { type: number, default: 30 }
        mode: { type: string, default: 'production' }
    ```
- **Common Mistakes**: Providing defaults for required inputs (makes `required` meaningless)

##### `description`

- **Type**: `string`
- **Required**: No
- **Description**: User-facing description for UI tooltips and documentation
- **Example**:
    ```yaml
    inputs:
        feature: { type: string, description: 'Name of the feature to implement' }
    ```
- **Common Mistakes**: Not documenting complex or ambiguous inputs

### Auto-Discovered Inputs

Inputs are automatically discovered from template usage in `prompt`, `script`, `when`, and `output` fields. Both explicit and auto-discovered inputs are merged with source tracking.

**Example**:

```yaml
# This flow will auto-discover 'userName' input
inputs:
    task: string # Explicit
steps:
    - type: model
      id: greet
      name: 'Greet User'
      model: haiku
      prompt: 'Hello ${{ inputs.userName }}, please complete: ${{ inputs.task }}'
      # 'userName' is auto-discovered with source: 'auto-discovered'
```

---

## Step Types Overview

All steps extend `BaseFlowStep` with common properties. Steps are discriminated by the `type` field.

### Step Type Summary

| Type                | Description                  | Use Case                                   |
| ------------------- | ---------------------------- | ------------------------------------------ |
| `model`             | Execute using an AI model    | Code generation, analysis, decision-making |
| `script`            | Execute shell script/command | Build tasks, testing, file operations      |
| `subflow`           | Execute another flow         | Composition, reusable workflows            |
| `user_intervention` | Require user approval/input  | Manual gates, approval workflows           |

---

## Model Steps

### ModelFlowStep

Executes a task using an AI model (Claude).

#### `type`

- **Value**: `'model'`
- **Required**: Yes
- **Description**: Discriminator for model step type

#### `id`

- **Type**: `string`
- **Required**: Yes
- **Description**: Unique step identifier within the flow
- **See**: [Common Step Properties](#common-step-properties)

#### `name`

- **Type**: `string`
- **Required**: Yes
- **Description**: Human-readable step name
- **See**: [Common Step Properties](#common-step-properties)

#### `model`

- **Type**: `ModelType` (`'sonnet'` | `'haiku'` | `'opus'`)
- **Required**: Yes
- **Description**: Which Claude model to use
- **Valid Values**:
    - `haiku`: Fast, cost-effective for simple tasks
    - `sonnet`: Balanced performance and capability
    - `opus`: Most capable, for complex reasoning
- **Example**:
    ```yaml
    - type: model
      id: implement
      name: 'Implement Feature'
      model: sonnet # Use Sonnet for implementation
      prompt: 'Implement the following: ${{ inputs.task }}'
    ```
- **Common Mistakes**: Using Opus for simple tasks, Haiku for complex reasoning

#### `prompt`

- **Type**: `string` (template string)
- **Required**: Yes
- **Description**: Prompt template with variable interpolation support
- **Template Syntax**: Supports `${{ inputs.varName }}`, `${{ steps.stepId.outputs.varName }}`, `${{ task.metadata.key }}`
- **Example**:

    ```yaml
    prompt: |
        Analyze the following task: ${{ inputs.task }}

        Previous analysis: ${{ steps.analyze.outputs.summary }}

        Task Priority: ${{ task.priority }}
    ```

- **Common Mistakes**: Not providing enough context, forgetting to declare dependencies
- **Related Fields**: Variables used must match `depends` declarations

#### `hostTools`

- **Type**: `HostTool[]` (optional, model steps only)
- **Description**: Tools the worker runs on its host for this step (closed argv, typed arguments, `sideEffect: read` only). Validated today; **not served to the model yet** (execution lands in later steps of slice 1).
- **Details**: [host-tools.md](host-tools.md). Never allowed on steps added by `provideSteps`. A tool's `cwd` defaults to `none` (fresh empty directory); `cwd: workspace` must be written and warns for config-driven executables (git, npm, make, ...).

#### Other Properties

See [Common Step Properties](#common-step-properties) for `context`, `output`, `depends`, `when`, `skipOnLoop`, `retry`, `onFailure`, `contract`.

**Complete Example**:

```yaml
- type: model
  id: code-review
  name: 'Review Generated Code'
  model: opus
  depends: [generate-code]
  prompt: |
      Review the following code implementation:
      ${{ steps.generate-code.outputs.implementation }}

      Check for:
      - Correctness
      - Performance
      - Security issues
  output:
      approved: { type: boolean }
      issues: { type: string }
      recommendations: { type: string }
```

---

## Script Steps

### ScriptFlowStep

Executes a shell script or command in the workspace.

#### `type`

- **Value**: `'script'`
- **Required**: Yes
- **Description**: Discriminator for script step type

#### `id`

- **Type**: `string`
- **Required**: Yes
- **Description**: Unique step identifier
- **See**: [Common Step Properties](#common-step-properties)

#### `name`

- **Type**: `string`
- **Required**: Yes
- **Description**: Human-readable step name
- **See**: [Common Step Properties](#common-step-properties)

#### `script`

- **Type**: `string` (template string)
- **Required**: Yes
- **Description**: Shell script or command to execute, supports variable interpolation
- **Template Syntax**: Same as `prompt` (supports `${{ }}` interpolation)
- **Example**:
    ```yaml
    - type: script
      id: build
      name: 'Build Project'
      script: |
          echo "Building version ${{ inputs.version }}"
          npm install
          npm run build
          echo "build_hash=$(git rev-parse HEAD)"
    ```
- **Common Mistakes**: Not handling errors, forgetting to echo output variables
- **Related Fields**: Use `output` to extract values from script output

#### `workingDir`

- **Type**: `string` (optional)
- **Required**: No
- **Default**: Workspace root directory
- **Description**: Working directory for script execution. Relative: resolved against the workspace root. Absolute: used as is and replaces the workspace (`flow validate` warns `WORKSPACE_WORKINGDIR_ABSOLUTE` when the flow's `workspace` is not `in-place`). The flow-level `workingDir` is the default; the step's wins. Model steps ignore it.
- **Example**:
    ```yaml
    - type: script
      id: test-frontend
      name: 'Test Frontend'
      script: npm test
      workingDir: packages/web-frontend
    ```
- **Common Mistakes**: Using absolute paths instead of relative paths

#### `env`

- **Type**: `Record<string, string>` (optional)
- **Required**: No
- **Description**: Environment variables to pass to the script
- **Example**:
    ```yaml
    - type: script
      id: deploy
      name: 'Deploy to Production'
      script: ./deploy.sh
      env:
          ENVIRONMENT: production
          API_KEY: ${{ inputs.apiKey }}
          VERSION: ${{ steps.build.outputs.version }}
    ```
- **Common Mistakes**: Hardcoding secrets instead of using inputs

#### `captureOutput`

- **Type**: `boolean` (optional)
- **Required**: No
- **Default**: `true`
- **Description**: Whether to capture stdout/stderr for output extraction
- **Example**:
    ```yaml
    - type: script
      id: log-only
      name: 'Log Message'
      script: echo "Deployment started"
      captureOutput: false # Don't capture, just log
    ```
- **Common Mistakes**: Setting to false when output extraction is needed

#### `shell`

- **Type**: `'bash' | 'cmd' | 'pwsh'` (optional, recommended)
- **Description**: Execution shell. Omitted: the shell depends on the platform and line count (validator warning).

#### `strict`

- **Type**: `boolean` (optional, bash only)
- **Default**: `true`
- **Description**: Bash steps run as `bash -e -u <script>`: a failing command mid-script (errexit) or an unset variable (nounset) fails the step. **Behaviour changed**: previously the exit code was the last command's, so `false` then `echo after` completed. Opt out per step with `strict: false`.
- **pipefail**: not enabled (scripts such as `cmd | grep -q` would fail with SIGPIPE, exit 141). Opt in with `set -o pipefail` in the script.
- **Scope**: applies to `shell: bash` and to the implicit multi-line bash path on Windows. Setting `strict` with `shell: cmd|pwsh` is a validation error; without `shell:` it is a warning.
- **Failure message**: `Script exited with code N` plus a line recalling strict mode and the opt-out.
- **Example**:
    ```yaml
    - type: script
      id: cleanup
      name: 'Best-effort cleanup'
      shell: bash
      strict: false # keep going when a command fails
      script: |
          rm ./cache/tmp
          echo done
    ```

#### `host`

- **Type**: `boolean` (optional, script steps only). Default: absent, same as `false`.
- **Meaning**: `true` asks the worker that serves the run to execute this script on its own machine, not in its isolation. A worker that isolates (the sandbox) runs EVERY script in the VM by default; mark only the script that must not (e.g. a plain `ls` of the host). A test suite that needs a dev server belongs in the VM: leave it unmarked. The core carries and validates the marker; the worker acts on it (see `WORKERS.md`, `assign`).
- **Static**: write the literal `true` or `false`. A string (`"true"`) or a template (`${{ ... }}`, also inside a string) is a validation error: the marker is a fact of the definition, not computed from inputs or outputs. To choose, write two steps and select one with `when:`.
- **Script only**: `host` on a model, subflow or user_intervention step is a validation error.
- **Never injected**: `provideSteps` refuses any injected step with `host` other than `false`, at any nesting depth and whatever the parent declares. The whole batch is refused; nothing is stripped.
- **Warning `HOST_SCRIPT_WITH_MODEL_STEPS`**: one per `host: true` script in a flow that also has a model step. It runs with the user's rights on a workspace an agent may have written (project files, `.git` config and hooks, package scripts). Fix: remove `host: true`, or keep it only when the script does not read files an agent wrote. `flow validate` prints it; `flow run` prints it on stderr when the run is accepted.
- **Shown** by `flow show <file>` as `host:true` on the step row (not by `flow show <execution>`, whose record holds no definition). Part of the definition and its hash like any field; a resumed run keeps the stored marker.
- **Example**:
    ```yaml
    - type: script
      id: list-host
      name: 'List the host folder'
      shell: bash
      host: true
      script: ls
    ```

#### `timeout`

- **Type**: positive number of **seconds** (optional, script steps; model steps use minutes). Max 2147483.
- **Default**: none. Without it a script that keeps printing is never failed by time; a silent one is failed by the daemon's `stepSilenceLimitSeconds` watchdog. Output counts as a sign of life (throttled `step_progress`, 5 s).
- **On expiry**: the script and its whole process tree are killed (SIGTERM, 5 s grace, SIGKILL; immediate on Windows). The step fails with a normal step failure naming the limit (`retry`/`onFailure` apply), not an engine failure.
- **Also**: a process started by the script that keeps its output open does not delay the step; it resolves ~2 s after the script exits, with a `[flow]` note in stderr. Such a process is left running unless the step timed out or the worker stopped.
- **Example**: `timeout: 300`

#### `secrets`

- **Type**: `string[]` (optional, script steps only)
- **Description**: Names of `type: password` inputs exposed to this step as environment variables (`secrets: [API_TOKEN]` then `$API_TOKEN`). Only steps listing a secret, or referencing `${{ inputs.NAME }}`, receive it.
- **Validation**: `SECRET_UNKNOWN` (not a declared password input), `SECRET_FORBIDDEN_STEP` (on a non-script step, or secret referenced by model/user_intervention/subflow steps or flow `env:`), `SECRET_INVALID_NAME`, `SECRET_BAD_REFERENCE` (password `default:` not `env://NAME` or `file://relative`), warning `SECRET_IN_SCRIPT_TEXT` (secret templated into script text).
- **Inputs**: `type: password` input values are references passed with `-i NAME=env://VAR` or `-i NAME=file://./path`; see [INPUT_TYPES_GUIDE](../INPUT_TYPES_GUIDE.md).
- **Example**:
    ```yaml
    inputs:
      API_TOKEN: { type: password, required: true }
    steps:
      - type: script
        id: call-api
        name: 'Call API'
        shell: bash
        secrets: [API_TOKEN]
        script: curl -s -H "Authorization: Bearer $API_TOKEN" https://example.invalid/
    ```

#### Interpolating values into `script`

- **Rule**: `${{ ... }}` in a script body is raw text substitution; the shell then parses the result. A value containing `$(...)`, backticks, quotes or `;` is executed or mangled. The same value passed through `env:` stays data.
- **Validation**: warning `SCRIPT_BODY_INTERPOLATION` for `inputs.X` (except number/integer/boolean/percentage/password inputs) and for `steps.X.outputs.*` of non-script steps (model, user_intervention, subflow, event). Outputs of script steps, `context.*` and `env:` values are not flagged.
- **Fix**: pass the value through `env:` and read `$NAME` (quoted) in the script. Interpolate only values you control (a path, a flag).
- **Example**:
    ```yaml
    - type: script
      id: log-task
      name: 'Log task'
      shell: bash
      env:
        TASK: '${{ inputs.task }}'
      script: printf '%s\n' "$TASK"
    ```

#### Other Properties

See [Common Step Properties](#common-step-properties) for `context`, `output`, `depends`, `when`, `skipOnLoop`, `retry`, `onFailure`, `contract`.

**Complete Example**:

```yaml
- type: script
  id: run-tests
  name: 'Run Test Suite'
  depends: [build]
  script: |
      echo "Running tests on build ${{ steps.build.outputs.hash }}"
      npm test -- --coverage
      echo "tests_passed=$(jq -r '.numPassedTests' coverage/summary.json)"
      echo "coverage=$(jq -r '.total.lines.pct' coverage/summary.json)"
  output:
      tests_passed: { type: number, pattern: 'tests_passed=(.*)' }
      coverage: { type: number, pattern: 'coverage=(.*)' }
  onFailure:
      goto: build
      maxIterations: 2
```

---

## SubFlow Steps

### SubFlowStep

Executes another flow as a sub-workflow (flow composition).

#### `type`

- **Value**: `'subflow'`
- **Required**: Yes
- **Description**: Discriminator for subflow step type

#### `id`

- **Type**: `string`
- **Required**: Yes
- **Description**: Unique step identifier
- **See**: [Common Step Properties](#common-step-properties)

#### `name`

- **Type**: `string`
- **Required**: Yes
- **Description**: Human-readable step name
- **See**: [Common Step Properties](#common-step-properties)

#### `flowId`

- **Type**: `string`
- **Required**: Yes
- **Description**: ID of the flow to execute (must exist in registry)
- **Example**:
    ```yaml
    - type: subflow
      id: run-tests
      name: 'Run Test Flow'
      flowId: test-suite # References another flow
      inputs:
          target: ${{ inputs.component }}
    ```
- **Common Mistakes**: Referencing non-existent flows, circular dependencies
- **Related Fields**: Must match a valid `FlowDefinition.id`

#### `inputs`

- **Type**: `Record<string, string>` (template strings)
- **Required**: Yes (can be empty object `{}`)
- **Description**: Template inputs to pass to the subflow
- **Template Syntax**: Same as other templates, supports `${{ }}` interpolation
- **Example**:
    ```yaml
    inputs:
        message: '${{ inputs.greeting }}'
        count: '${{ steps.calculate.outputs.value }}'
        metadata: '${{ task.projectName }}'
    ```
- **Common Mistakes**: Not matching subflow's required inputs, type mismatches

#### `workspaceStrategy`

- **Type**: `WorkspaceStrategy` (`'inherit'` | `'separate'`)
- **Required**: No
- **Default**: `'inherit'`
- **Description**: Whether subflow uses parent's workspace or creates separate one
- **Valid Values**:
    - `inherit`: Use parent flow's workspace (default, most efficient)
    - `separate`: Create isolated workspace for subflow
- **Example**:
    ```yaml
    - type: subflow
      id: dangerous-operation
      name: 'Run in Isolated Workspace'
      flowId: experimental-task
      workspaceStrategy: separate # Isolate potential damage
      inputs:
          task: ${{ inputs.experimentalFeature }}
    ```
- **Common Mistakes**: Using `separate` unnecessarily (slower)

#### `output`

- **Type**: `SubFlowStepOutput` (template mapping)
- **Required**: No
- **Description**: Maps subflow outputs to parent flow variables using template syntax
- **Template Syntax**: Extract using `${{ steps.substepId.outputs.varName }}`
- **Example**:
    ```yaml
    output:
        result: '${{ steps.echo.outputs.result }}'
        status: '${{ steps.validate.outputs.status }}'
        # Can also use OutputVariableConfig format:
        parsed: { type: number, from: '${{ steps.calc.outputs.value }}', transform: 'parseInt' }
    ```
- **Common Mistakes**: Referencing non-existent subflow step outputs

#### `allowRecursion`

- **Type**: `boolean` (optional)
- **Required**: No
- **Default**: `false`
- **Description**: Allow flow to call itself recursively (must be explicit for safety)
- **Example**:
    ```yaml
    - type: subflow
      id: recurse
      name: 'Recursive Call'
      flowId: test-recursive-countdown # Same flow
      allowRecursion: true # MUST be explicit
      when: "${{ steps.calculate.outputs.continue === 'true' }}"
      inputs:
          count: '${{ steps.calculate.outputs.next }}'
    ```
- **Common Mistakes**: Forgetting exit condition (`when` clause), infinite recursion

#### Other Properties

See [Common Step Properties](#common-step-properties) for `context`, `depends`, `when`, `skipOnLoop`, `retry`, `onFailure`, `contract`.

**Complete Example**:

```yaml
- type: subflow
  id: deploy-component
  name: 'Deploy Using Standard Flow'
  flowId: standard-deploy
  depends: [build, test]
  workspaceStrategy: inherit
  inputs:
      component: '${{ inputs.componentName }}'
      version: '${{ steps.build.outputs.version }}'
      testResults: '${{ steps.test.outputs.summary }}'
  output:
      deploymentUrl: '${{ steps.publish.outputs.url }}'
      deploymentStatus: '${{ steps.publish.outputs.status }}'
```

---

## User Intervention Steps

### UserInterventionStep

Pauses flow execution to request user approval, input, or choice.

#### `type`

- **Value**: `'user_intervention'`
- **Required**: Yes
- **Description**: Discriminator for user intervention step type

#### `id`

- **Type**: `string`
- **Required**: Yes
- **Description**: Unique step identifier
- **See**: [Common Step Properties](#common-step-properties)

#### `name`

- **Type**: `string`
- **Required**: Yes
- **Description**: Human-readable step name
- **See**: [Common Step Properties](#common-step-properties)

#### `interventionType`

- **Type**: `'approval'` | `'question'` | `'choice'`
- **Required**: Yes
- **Description**: Type of user intervention required
- **Valid Values**:
    - `approval`: Binary approve/reject decision
    - `question`: Free-form or typed user input
    - `choice`: Select from predefined options
- **Example**: See type-specific configurations below

#### `blocking`

- **Type**: `boolean` (optional)
- **Required**: No
- **Default**: `true`
- **Description**: Whether to block flow execution until user responds
- **Example**:
    ```yaml
    - type: user_intervention
      id: notify
      name: 'Notify Admin'
      interventionType: approval
      blocking: false # Don't wait for response
      approval:
          title: 'Review deployment logs'
    ```
- **Common Mistakes**: Using `blocking: false` for critical approvals

#### `timeout`

- **Type**: Object (optional)
- **Required**: No
- **Description**: Timeout configuration for intervention
- **Properties**:
    - `minutes` (number, required): Timeout duration
    - `onTimeout` (`'fail'` | `'continue'` | `'default'`, required): Action on timeout
    - `defaultValue` (any, optional): Value to use when `onTimeout: 'default'`
- **Example**:
    ```yaml
    timeout:
        minutes: 60
        onTimeout: default
        defaultValue: false # Auto-reject after 1 hour
    ```
- **Common Mistakes**: Not providing `defaultValue` when `onTimeout: 'default'`

#### `approval` (for `interventionType: approval`)

- **Type**: Object (required when `interventionType: approval`)
- **Properties**:
    - `title` (string, required): Title shown to user
    - `description` (string, optional): Detailed description/context
    - `allowReject` (boolean, optional, default: `false`): Whether user can reject
- **Example**:
    ```yaml
    - type: user_intervention
      id: approve-deploy
      name: 'Approve Production Deployment'
      interventionType: approval
      approval:
          title: 'Approve Deployment to Production'
          description: 'Data hash: ${{ steps.prepare.outputs.hash }}. Review and approve.'
          allowReject: true
    ```

#### `question` (for `interventionType: question`)

- **Type**: Object (required when `interventionType: question`)
- **Properties**:
    - `question` (string, required): Question to ask user
    - `responseType` (`'text'` | `'number'` | `'boolean'`, required): Expected response type
    - `validation` (ValidationRule[], optional): Validation rules for response
- **Example**:
    ```yaml
    - type: user_intervention
      id: ask-version
      name: 'Ask Target Version'
      interventionType: question
      question:
          question: 'What version should we deploy?'
          responseType: text
          validation:
              - type: pattern
                value: '^[0-9]+\.[0-9]+\.[0-9]+$'
                message: 'Must be semantic version (e.g., 1.2.3)'
    ```

#### `choice` (for `interventionType: choice`)

- **Type**: Object (required when `interventionType: choice`)
- **Properties**:
    - `question` (string, required): Question/prompt for choice
    - `options` (array of objects, required): Available choices
        - `id` (string): Option identifier
        - `label` (string): Display label
        - `description` (string, optional): Option description
    - `allowMultiple` (boolean, optional, default: `false`): Allow multiple selections
- **Example**:
    ```yaml
    - type: user_intervention
      id: select-env
      name: 'Select Deployment Environment'
      interventionType: choice
      choice:
          question: 'Which environment should we deploy to?'
          options:
              - id: staging
                label: 'Staging'
                description: 'Deploy to staging environment'
              - id: production
                label: 'Production'
                description: 'Deploy to production (requires approval)'
          allowMultiple: false
    ```

#### `output`

- **Type**: `StepOutput`
- **Required**: Recommended (to capture user response)
- **Description**: Extract values from intervention response using `from` field
- **Available Fields**:
    - `intervention.approved` (boolean): Whether approved (approval type)
    - `intervention.userResponse` (string): User's raw response
    - `intervention.comment` (string): Optional comment from user
    - `intervention.answeredBy` (string): User ID who answered
    - `intervention.answeredAt` (string): Timestamp of response
- **Example**:
    ```yaml
    output:
        approved: { type: boolean, from: 'intervention.approved' }
        userResponse: { type: string, from: 'intervention.userResponse' }
        comment: { type: string, from: 'intervention.comment' }
        answeredBy: { type: string, from: 'intervention.answeredBy' }
    ```
- **Common Mistakes**: Not using `from` field for extraction, using `pattern` instead

#### Other Properties

See [Common Step Properties](#common-step-properties) for `context`, `depends`, `when`, `skipOnLoop`, `retry`, `onFailure`, `contract`.

**Complete Example**:

```yaml
- type: user_intervention
  id: approval
  name: 'Approve Deployment'
  interventionType: approval
  blocking: true
  depends: [prepare]
  timeout:
      minutes: 120
      onTimeout: fail
  approval:
      title: 'Approve Deployment to Production'
      description: 'Version: ${{ steps.prepare.outputs.version }}. Please review.'
      allowReject: true
  output:
      approved: { type: boolean, from: 'intervention.approved' }
      comment: { type: string, from: 'intervention.comment', required: false }
      answeredBy: { type: string, from: 'intervention.answeredBy' }
  onFailure:
      goto: prepare
      maxIterations: 3
```

---

## Common Step Properties

Properties shared by all step types (part of `BaseFlowStep`).

### `id`

- **Type**: `string`
- **Required**: Yes
- **Description**: Unique identifier within the flow
- **Validation**: Must be unique within flow, kebab-case recommended
- **Example**: `"implement"`, `"run-tests"`, `"deploy-prod"`
- **Common Mistakes**: Duplicate IDs, generic names like `"step1"`
- **Related Fields**: Referenced by `depends`, `onFailure.goto`, output templates

### `name`

- **Type**: `string`
- **Required**: Yes
- **Description**: Human-readable name for UI display and logs
- **Example**: `"Implement Feature"`, `"Run Test Suite"`
- **Common Mistakes**: Using same as ID instead of descriptive name

### `depends`

- **Type**: `string[]` (array of step IDs, optional)
- **Required**: No
- **Default**: `[]` (no dependencies)
- **Description**: Step IDs that must complete successfully before this step runs
- **Example**:
    ```yaml
    - type: script
      id: deploy
      name: 'Deploy'
      depends: [build, test] # Wait for both
      script: ./deploy.sh
    ```
- **Common Mistakes**: Forgetting to declare dependencies when using step outputs
- **Related Fields**: Must match valid step IDs, creates DAG edges

### `when`

- **Type**: `string` (JavaScript expression, optional)
- **Required**: No
- **Description**: Conditional expression evaluated to boolean; step skips if false
- **Template Syntax**: Supports `${{ }}` interpolation for context access
- **Available Context**: `inputs.*`, `steps.*.outputs.*`, `task.*`
- **Example**:
    ```yaml
    - type: script
      id: deploy-prod
      name: 'Deploy to Production'
      when: '${{ steps.approval.outputs.approved === true }}'
      depends: [approval]
      script: ./deploy-prod.sh
    ```
- **Common Mistakes**: Syntax errors, referencing undefined variables
- **Related Fields**: Evaluated after `depends` completion

### `skipOnLoop`

- **Type**: `boolean` (optional)
- **Required**: No
- **Default**: `false`
- **Description**: Skip this step when flow loops back (via `onFailure.goto`)
- **Use Case**: One-time setup steps that shouldn't repeat in feedback loops
- **Example**:

    ```yaml
    - type: script
      id: setup
      name: 'One-Time Setup'
      skipOnLoop: true # Only run first time
      script: ./setup-environment.sh

    - type: script
      id: test
      name: 'Run Tests'
      depends: [setup]
      onFailure:
          goto: implement # Loop back, 'setup' will be skipped
      script: npm test
    ```

- **Common Mistakes**: Skipping critical validation steps
- **Related Fields**: Only relevant when `onFailure.goto` creates loops

### `retry`

- **Type**: [`RetryConfig`](#retryconfig) (optional)
- **Required**: No
- **Description**: Automatic retry configuration for transient failures
- **Example**:
    ```yaml
    retry:
        maxAttempts: 3
        backoff: exponential
    ```
- **Common Mistakes**: Retrying non-idempotent operations
- **Related Fields**: Separate from `onFailure` feedback loops

### `onFailure`

- **Type**: [`FailureConfig`](#failureconfig) (optional)
- **Required**: No
- **Description**: Feedback loop configuration using `goto` to jump back on failure
- **Example**: See [Feedback Loops](#feedback-loops)
- **Common Mistakes**: Infinite loops without proper exit conditions
- **Related Fields**: Creates cycles in DAG, tracks iterations

### `context`

- **Type**: [`StepContext`](#stepcontext) (optional)
- **Required**: No
- **Description**: Additional context to provide to the step (files, previous outputs, task metadata)
- **Example**:
    ```yaml
    context:
        files: ['src/**/*.ts', 'tests/**/*.test.ts']
        previousOutputs: [analyze, lint]
        taskMetadata: [projectName, priority]
    ```
- **Common Mistakes**: Including too much context (token bloat)

### `output`

- **Type**: [`StepOutput`](#output-extraction)
- **Required**: No
- **Description**: Define variables to extract from step execution
- **Example**: See [Output Extraction](#output-extraction)
- **Common Mistakes**: Not defining outputs used by later steps

### `contract`

- **Type**: [`StepContract`](#stepcontract) (optional)
- **Required**: No
- **Description**: Input/output validation rules (pre/post-process contracts)
- **Example**:
    ```yaml
    contract:
        preProcess:
            required: [version, environment]
            validateInputs:
                version:
                    - type: pattern
                      value: '^[0-9]+\.[0-9]+\.[0-9]+$'
        postProcess:
            required: [deploymentUrl]
            validateOutputs:
                deploymentUrl:
                    - type: pattern
                      value: '^https://'
    ```
- **Common Mistakes**: Over-validating, not providing clear error messages

### `requires`

- **Type**: `string[]` (optional; also a [flow-level property](#requires))
- **Description**: Guarantees the worker must provide for this step. Added to the flow's `requires`.
- **See**: [`requires` (flow level)](#requires) for syntax and checks

### `profile`

- **Type**: `string` (optional; also a [flow-level property](#profile))
- **Description**: Named set of requirements for this step, added to the flow's `requires` and `profile`.

---

## Output Extraction

### StepOutput

Map of variable names to extraction configurations.

**Type**: `Record<string, OutputVariableConfig>`

### OutputVariableConfig

Configuration for extracting a single output variable.

#### `type`

- **Type**: `VariableType` (`'string'` | `'number'` | `'boolean'` | `'object'`)
- **Required**: Yes
- **Description**: Expected type of extracted value
- **Example**: `{ type: string }`

#### `pattern`

- **Type**: `string` (regex pattern, optional)
- **Required**: No (but common for script/model steps)
- **Description**: Regex with capture group for extracting value from text output
- **Format**: Must contain exactly one capture group `(.*)`
- **Example**:
    ```yaml
    output:
        version: { type: string, pattern: 'version=(.*)' }
        count: { type: number, pattern: 'tests_passed=(\d+)' }
        status: { type: boolean, pattern: 'success=(true|false)' }
    ```
- **Common Mistakes**: Missing capture group, multiple capture groups, wrong escaping
- **Related Fields**: Not used with `from` (for user_intervention steps)

#### `from`

- **Type**: `string` (path expression, optional)
- **Required**: No (but required for user_intervention steps)
- **Description**: Source path for extraction from structured data
- **Format**: Dot-notation path (e.g., `'intervention.approved'`)
- **Available Paths** (user_intervention):
    - `intervention.approved` (boolean)
    - `intervention.userResponse` (string)
    - `intervention.comment` (string)
    - `intervention.answeredBy` (string)
    - `intervention.answeredAt` (string)
- **Example**:
    ```yaml
    output:
        approved: { type: boolean, from: 'intervention.approved' }
        comment: { type: string, from: 'intervention.comment' }
    ```
- **Common Mistakes**: Using `pattern` instead of `from` for user_intervention
- **Related Fields**: Mutually exclusive with `pattern`

#### `required`

- **Type**: `boolean` (optional)
- **Required**: No
- **Default**: `false`
- **Description**: Whether extraction must succeed (step fails if missing)
- **Example**:
    ```yaml
    output:
        version: { type: string, pattern: 'version=(.*)', required: true }
        notes: { type: string, pattern: 'notes=(.*)', required: false }
    ```
- **Common Mistakes**: Not marking critical outputs as required

#### `transform`

- **Type**: `TransformFunction` | `string` (optional)
- **Required**: No
- **Description**: Transform function to apply after extraction
- **Valid Values**: `parseJSON`, `parseYAML`, `parseInt`, `parseFloat`, `parseBoolean`, `trim`, `toLowerCase`, `toUpperCase`, `split`
- **Example**:
    ```yaml
    output:
        config: { type: object, pattern: 'config=(.*)', transform: parseJSON }
        count: { type: number, pattern: 'count=(.*)', transform: parseInt }
        tags: { type: string, pattern: 'tags=(.*)', transform: split }
    ```
- **Common Mistakes**: Wrong transform for type, forgetting to transform JSON strings

#### `default`

- **Type**: `any` (optional)
- **Required**: No
- **Description**: Default value if extraction fails (only for non-required fields)
- **Example**:
    ```yaml
    output:
        timeout: { type: number, pattern: 'timeout=(\d+)', default: 30 }
        enabled: { type: boolean, pattern: 'enabled=(.*)', default: true }
    ```
- **Common Mistakes**: Providing default for required fields (conflicts with `required`)

**Complete Example**:

```yaml
output:
    # Script output extraction with pattern
    version: { type: string, pattern: 'version=(.*)', required: true }
    buildHash: { type: string, pattern: 'hash=([a-f0-9]+)', required: true }
    testsPassed: { type: number, pattern: 'tests_passed=(\d+)', transform: parseInt }

    # User intervention extraction with from
    approved: { type: boolean, from: 'intervention.approved', required: true }
    comment: { type: string, from: 'intervention.comment', default: '' }

    # Complex extraction with transform
    metadata: { type: object, pattern: 'metadata=(.*)', transform: parseJSON }
```

---

## Template Syntax

Templates use `${{ }}` syntax for variable interpolation.

### Template Contexts

Templates can access three contexts:

#### 1. Inputs

Access flow inputs declared in `inputs` section.

**Syntax**: `${{ inputs.variableName }}`

**Example**:

```yaml
inputs:
    task: string
    version: { type: string, default: '1.0.0' }

steps:
    - type: model
      id: implement
      name: 'Implement'
      model: sonnet
      prompt: 'Implement ${{ inputs.task }} for version ${{ inputs.version }}'
```

#### 2. Step Outputs

Access outputs from previously completed steps.

**Syntax**: `${{ steps.stepId.outputs.variableName }}`

**Example**:

```yaml
steps:
    - type: script
      id: build
      name: 'Build'
      script: |
          npm run build
          echo "hash=$(git rev-parse HEAD)"
      output:
          hash: { type: string, pattern: 'hash=(.*)' }

    - type: model
      id: document
      name: 'Document Build'
      depends: [build]
      prompt: 'Document build with hash: ${{ steps.build.outputs.hash }}'
```

#### 3. Task Metadata

Access task-level metadata fields.

**Not populated by the current daemon**: `task.*` reads the task metadata of the run, which flow-cli always sets to `{}` and which no `flow run` option fills. `${{ task.priority }}` then fails the step with `Property 'priority' not found`. Pass task data as inputs (`flow run -i priority=high`, read as `${{ inputs.priority }}`). The syntax below is the legacy task model.

**Syntax**: `${{ task.metadataKey }}`

**Example**:

```yaml
steps:
    - type: model
      id: prioritize
      name: 'Prioritize'
      model: haiku
      prompt: |
          Task: ${{ inputs.task }}
          Priority: ${{ task.priority }}
          Project: ${{ task.projectName }}
```

#### `context.*` names

| Name                       | Value                                                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `context.cwd`              | Directory the run was launched from.                                                                                   |
| `context.projectDir`       | The main project folder only when the run was launched through the main path (`RunProjectResolver`); otherwise the launch directory. |
| `context.workspaceDir`     | The workspace the steps run in.                                                                                        |
| `context.flowDir`          | Directory of the flow file the run was loaded from (for a flow id: the `flows.yml` holding the entry); fails loudly when not provided. Usable in `script`, step and flow `env:`; not in `workspace:`, `requires` or `hostTools`. |
| `context.outputsDir`       | `<project>/.flow/runs/<executionId>.meta/outputs`; relative `writeOutput` paths land here, not in the workspace.       |
| `context.workingDir`       | Only when the flow declares `workingDir`.                                                                              |
| `context.lastSubStepError` | Last sub-step error, in the re-queued parent's prompt.                                                                 |
| `context.subStepErrors`    | All accumulated sub-step errors of the parent.                                                                         |

- No template name exists for the `executionId` or for the `.meta` folder itself.
- Script processes get no `FLOW_*` run variable: pass values with `env:`.
- The `.meta` folder is kept until the execution record expires (`logs.retainDays`, default 30).

### Template Locations

Templates can be used in:

- Step `prompt` (ModelFlowStep)
- Step `script` (ScriptFlowStep)
- Step `inputs` (SubFlowStep)
- Step `env` (ScriptFlowStep)
- Step `when` (conditional execution)
- Step `approval.description` (UserInterventionStep)
- Output `from` paths (when using templates in SubFlowStep)

### Block Conditionals

`{% if expr %}...{% endif %}` renders a block only when the condition is truthy. The expression uses the same resolution rules as `${{ }}`. Discarded branches are not evaluated — missing variables in a false branch never throw.

```yaml
prompt: |
    {% if subSteps.validate.status.failed %}
    Previous attempt failed:
    ${{ subSteps.validate.outputs.stderr }}
    {% endif %}
    Generate a flow for: ${{ inputs.description }}
```

`{% if expr %}...{% else %}...{% endif %}` is also supported.

### Sub-Step Context (`subSteps.*`)

When a sub-step fails and its parent model step restarts, the failed sub-step's results are available under `subSteps`:

| Expression                              | Value                                        |
| --------------------------------------- | -------------------------------------------- |
| `${{ subSteps.stepId.outputs.stderr }}` | stderr captured from the failed script       |
| `${{ subSteps.stepId.outputs.stdout }}` | stdout captured from the failed script       |
| `${{ subSteps.stepId.status.failed }}`  | `true` when status is `failed`, else `false` |

`subSteps` is absent on the first run — the `{% if subSteps.stepId.status.failed %}` block evaluates to false cleanly.

`${{ subStepFeedback }}` (bare root) is every failed sub-step's feedback aggregated into one string (`[stepId]\n<stderr|rawOutput|stdout>`), empty before any failure. Use it in the parent's prompt instead of wiring each sub-step by hand.

`flow validate` accepts it everywhere; it warns (`UNDEFINED_VARIABLE`) when no step declares `parent: <this step>`, because it then always renders empty.

### Sub-Step Failure Resumes the Parent's Session

When a sub-step fails and its parent **model** step is re-run, the parent resumes the session of its previous run (`session_id` from its own last run; no `session:` field needed) and receives one new user message: the failed sub-steps' feedback (`subStepFeedback`, stderr preferred) in a short wrapper. The step's `prompt` is **not rendered or sent again**.

| Situation                                           | Behaviour                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------- |
| First launch                                        | Unchanged: `prompt` rendered, `subSteps` / `subStepFeedback` empty                    |
| Re-run after sub-step failure                       | Resume + feedback only; `{% if subSteps... %}` blocks in `prompt` are never evaluated |
| No `session_id` recorded, or provider cannot resume | Step fails with an actionable error (never a fresh conversation)                      |
| `maxSubStepIterations` exhausted                    | Parent fails terminally, as before                                                    |
| Parent is a `script` step                           | Unchanged (re-run as before)                                                          |

Providers that resume: `claude`, `opencode`, `codex`. Several failing sub-steps (`subStepStrategy: wait-all`) arrive in one message. Flows that still reference `subSteps` / `subStepFeedback` in `prompt` keep working; those references only matter on the first launch.

Optional model-step field `subStepFeedbackPrompt`: custom wrapper, must contain `${{ subStepFeedback }}` (validated). Default: "The sub-step(s) that checked your previous answer failed. Their feedback follows. Fix what they report, then answer again." + feedback.

```yaml
- id: classify
  type: model
  prompt: Classify ${{ inputs.text }}
  subStepFeedbackPrompt: |
      Validation failed, fix your answer:
      ${{ subStepFeedback }}
- id: classify_validate
  type: script
  parent: classify
  script: ./validate.sh
```

Workers built before this feature (no `sub-step-session-resume` in `ready.features`) re-render the whole prompt; the daemon logs a warning in the execution log when it dispatches such a relaunch to one.

### Roots accepted by `flow validate`

Same set as the renderer (enforced by `TemplateContract.test.ts`): `inputs.*`, `steps.<id>.outputs.*`, `steps.<id>.meta.*`, `task.*`, `context.*` (dotted paths allowed for `inputs`/`task`/`context`), `subSteps.<id>.outputs.*`, `subSteps.<id>.status.failed`, `subStepFeedback`. Escaped `$${{ ... }}` is ignored by all validators, as by the renderer.

Any other root (e.g. `flow.allLogs`, `env.X`) is an `INVALID_TEMPLATE_SYNTAX` error naming the root and listing the valid ones; `flow.*` was previously accepted by the validator but failed at runtime.

On Windows, a script step killed by an NTSTATUS exit code (>= 0xC0000000, e.g. 3221225794) reports it as hex + name (`0xC0000142 STATUS_DLL_INIT_FAILED`) plus the shell and cwd used. `0xC0000142` adds a hint and bash/conhost/node process counts (`unavailable (<cause>)` if `tasklist` fails). Other exit codes keep `Script exited with code N`.

### Escape Syntax (`$${{ }}`)

`$${{ expr }}` outputs a **literal** `${{ expr }}` without substitution. Use this when a step generates content that will itself be interpreted as a flow template (e.g., a model step that generates a YAML flow).

```yaml
# In a prompt — model receives the literal string ${{ inputs.taskId }}
script: |
    task set-status $${{ inputs.taskId }} done
```

After rendering: `task set-status ${{ inputs.taskId }} done` (not the current task ID value).

**Rule of thumb:** `$${{ }}` is only needed in meta-flows that generate other flows. Normal flows never need it.

**Bash scripts**: `$${{ expr }}` renders to `${{ expr }}` before bash runs, and bash will try to evaluate `${{ }}` as a parameter expansion (which fails). Use the DOLLAR trick instead for bash scripts that need to output `${{ }}` at runtime:

```yaml
script: |
    DOLLAR='$'
    echo "Use ${DOLLAR}{{ inputs.taskId }} in your script"
```

### Rendered Prompt Logging

The fully-rendered prompt is emitted as a `[rendered prompt]` debug log entry before the model CLI launches, visible in `flow cli logs -f -H`. Use this to verify that `$${{ }}` escaping and `{% if %}` blocks resolved as expected.

### Common Mistakes

1. **Missing Dependencies**: Using `${{ steps.stepId.outputs.var }}` without `depends: [stepId]`
2. **Typos**: Misspelling variable names (`${{ intpus.task }}` instead of `${{ inputs.task }}`)
3. **Type Mismatches**: Interpolating objects directly without transforms
4. **Undefined Variables**: Referencing variables not declared in inputs or outputs
5. **`$${{ }}` in bash scripts**: Renders to `${{ }}` which bash fails to expand — use the DOLLAR trick (see above)

---

## Conditional Execution

### The `when` Clause

Steps can be conditionally executed using JavaScript expressions.

#### Syntax

```yaml
when: '${{ expression }}'
```

Expression is evaluated to boolean:

- `true`: Step executes
- `false`: Step is skipped

#### Available Context

Same as templates: `inputs.*`, `steps.*.outputs.*`, `task.*`

#### Expression Language

Standard JavaScript boolean expressions:

- **Equality**: `===`, `!==`
- **Comparison**: `>`, `<`, `>=`, `<=`
- **Logical**: `&&`, `||`, `!`
- **Ternary**: `condition ? true : false`

#### Examples

**Simple Boolean Check**:

```yaml
- type: script
  id: deploy-prod
  name: 'Deploy to Production'
  when: '${{ steps.approval.outputs.approved === true }}'
  depends: [approval]
  script: ./deploy.sh
```

**Numeric Comparison**:

```yaml
- type: model
  id: optimize
  name: 'Optimize Performance'
  when: '${{ steps.test.outputs.coverage < 80 }}'
  depends: [test]
  model: sonnet
  prompt: 'Optimize test coverage (currently ${{ steps.test.outputs.coverage }}%)'
```

**String Comparison**:

```yaml
- type: script
  id: deploy-staging
  name: 'Deploy to Staging'
  when: "${{ inputs.environment === 'staging' }}"
  script: ./deploy-staging.sh
```

**Multiple Conditions**:

```yaml
- type: script
  id: alert-failure
  name: 'Alert on Test Failure'
  when: "${{ steps.test.outputs.passed === false && task.priority === 'high' }}"
  depends: [test]
  script: ./send-alert.sh
```

**Existence Check**:

```yaml
- type: model
  id: handle-error
  name: 'Handle Error Case'
  when: '${{ steps.build.outputs.error !== undefined }}'
  depends: [build]
  model: haiku
  prompt: 'Handle error: ${{ steps.build.outputs.error }}'
```

### Conditional Branching Pattern

Create mutually exclusive paths:

```yaml
steps:
    - type: script
      id: check
      name: 'Check Condition'
      script: |
          if [ ${{ inputs.value }} -gt 50 ]; then
            echo "path=high"
          else
            echo "path=low"
          fi
      output:
          path: { type: string, pattern: 'path=(.*)' }

    - type: script
      id: high-path
      name: 'High Value Path'
      when: "${{ steps.check.outputs.path === 'high' }}"
      depends: [check]
      script: ./handle-high.sh

    - type: script
      id: low-path
      name: 'Low Value Path'
      when: "${{ steps.check.outputs.path === 'low' }}"
      depends: [check]
      script: ./handle-low.sh
```

### Common Mistakes

1. **Missing Quotes**: `when: ${{ expr }}` instead of `when: "${{ expr }}"`
2. **Wrong Operators**: Using `=` instead of `===`
3. **Undefined References**: Checking variables that might not exist
4. **Type Coercion**: Comparing different types without explicit conversion

---

## Feedback Loops

### FailureConfig

Enables feedback loops using `onFailure.goto` to jump back to previous steps.

#### `goto`

- **Type**: `string` (step ID, optional)
- **Required**: No (but required for loops)
- **Description**: Step ID to jump back to when current step fails
- **Creates**: Feedback loop in the flow DAG
- **Example**:

    ```yaml
    - type: script
      id: implement
      name: 'Implement'
      script: ./implement.sh

    - type: script
      id: test
      name: 'Test'
      depends: [implement]
      onFailure:
          goto: implement # Loop back on test failure
      script: npm test
    ```

- **Common Mistakes**: Creating infinite loops, pointing to non-existent steps
- **Related Fields**: Target step must exist and be reachable

#### `maxIterations`

- **Type**: `number` (optional)
- **Required**: No
- **Default**: `3`
- **Description**: Maximum times this step can execute before failing permanently
- **Purpose**: Prevent infinite loops
- **Example**:
    ```yaml
    onFailure:
        goto: implement
        maxIterations: 5 # Allow up to 5 attempts
    ```
- **Common Mistakes**: Setting too low (prevents useful retries), too high (wastes resources)

#### `resetOnSuccess`

- **Type**: `boolean` (optional)
- **Required**: No
- **Default**: `false`
- **Description**: Reset iteration counter when target step succeeds
- **Use Case**: Multi-step loops where intermediate failures should reset count
- **Example**:

    ```yaml
    - type: script
      id: implement
      name: 'Implement'
      script: ./implement.sh

    - type: script
      id: review
      name: 'Review'
      depends: [implement]
      onFailure:
          goto: implement
          maxIterations: 3
          resetOnSuccess: true # Reset count if 'implement' succeeds
      script: ./review.sh
    ```

#### `addComment`

- **Type**: `string` (optional)
- **Required**: No
- **Description**: Auto-comment to add when loop is triggered (Phase 4 feature)
- **Example**:
    ```yaml
    onFailure:
        goto: implement
        addComment: 'Tests failed, looping back for fixes (attempt ${{ meta.iterations.test }})'
    ```

### Loop Metadata

Available in execution context via `meta` object:

- `meta.iterations.stepId`: Number of times each step has executed
- `meta.totalLoops`: Total number of loops triggered
- `meta.inLoop`: Boolean indicating if currently in a loop

**Example Usage**:

```yaml
- type: model
  id: analyze-loop
  name: 'Analyze Loop State'
  model: haiku
  prompt: |
      Current iteration of 'test' step: ${{ meta.iterations.test }}
      Total loops in flow: ${{ meta.totalLoops }}
      Currently in loop: ${{ meta.inLoop }}
```

### Loop Patterns

#### Basic Test-Fix Loop

```yaml
steps:
    - type: script
      id: implement
      name: 'Implement Feature'
      script: ./implement.sh

    - type: script
      id: test
      name: 'Run Tests'
      depends: [implement]
      onFailure:
          goto: implement
          maxIterations: 3
      script: npm test

    - type: script
      id: deploy
      name: 'Deploy'
      depends: [test] # Only runs after test passes
      script: ./deploy.sh
```

#### Multi-Review with Selective Skip

```yaml
steps:
    - type: script
      id: implement
      name: 'Implement'
      script: ./implement.sh

    # One-time setup review (skip on loop)
    - type: script
      id: review-quality
      name: 'Quality Review'
      depends: [implement]
      skipOnLoop: true # Only first time
      script: ./review-quality.sh

    # Repeated security review
    - type: script
      id: review-security
      name: 'Security Review'
      depends: [implement]
      onFailure:
          goto: implement
          maxIterations: 2
          resetOnSuccess: true
      script: ./review-security.sh

    - type: script
      id: deploy
      name: 'Deploy'
      depends: [review-quality, review-security]
      script: ./deploy.sh
```

#### Recursive Subflow with Exit Condition

```yaml
steps:
    - type: script
      id: calculate
      name: 'Calculate Next'
      script: |
          next=$(( ${{ inputs.count }} - 1 ))
          if [ $next -ge 0 ]; then
            echo "continue=true"
            echo "next=$next"
          else
            echo "continue=false"
          fi
      output:
          continue: { type: string, pattern: 'continue=(.*)' }
          next: { type: string, pattern: 'next=(.*)' }

    - type: subflow
      id: recurse
      name: 'Recursive Call'
      flowId: countdown # Same flow
      allowRecursion: true
      when: "${{ steps.calculate.outputs.continue === 'true' }}"
      depends: [calculate]
      inputs:
          count: '${{ steps.calculate.outputs.next }}'
```

---

## Status Transitions

### StatusTransitions

Controls task status updates when flow completes.

#### `onSuccess`

- **Type**: `TaskStatus`
- **Required**: Yes
- **Default**: `"review"`
- **Description**: Status to set when flow completes successfully
- **Valid Values**: Any `TaskStatus` enum value (e.g., `approved`, `review`, `done`)
- **Example**:
    ```yaml
    statusTransitions:
        onSuccess: approved # Auto-approve on success
        onFailure: changes_requested
    ```

#### `onFailure`

- **Type**: `TaskStatus`
- **Required**: Yes
- **Default**: `"changes_requested"`
- **Description**: Status to set when flow fails
- **Valid Values**: Any `TaskStatus` enum value (e.g., `todo`, `changes_requested`, `failed`)
- **Example**:
    ```yaml
    statusTransitions:
        onSuccess: review
        onFailure: todo # Return to todo on failure
    ```

### Common Patterns

**Automated Deployment Flow**:

```yaml
statusTransitions:
    onSuccess: approved
    onFailure: changes_requested
```

**Manual Review Flow**:

```yaml
statusTransitions:
    onSuccess: review # Requires manual review
    onFailure: changes_requested
```

**Debug/Test Flow**:

```yaml
statusTransitions:
    onSuccess: approved
    onFailure: todo
```

---

## Lifecycle Hooks

### FlowHooks

Commands to execute at flow lifecycle events.

#### `onStart`

- **Type**: `string` (shell command, optional)
- **Required**: No
- **Description**: Command executed when flow starts (before any steps)
- **Example**:
    ```yaml
    hooks:
        onStart: 'echo "Flow started at $(date)"'
    ```
- **Common Mistakes**: Using blocking commands, commands that might fail

#### `onComplete`

- **Type**: `string` (shell command, optional)
- **Required**: No
- **Description**: Command executed when flow completes successfully (after all steps)
- **Example**:
    ```yaml
    hooks:
        onComplete: |
            echo "Flow completed successfully"
            ./send-notification.sh "Success"
    ```

#### `onError`

- **Type**: `string` (shell command, optional)
- **Required**: No
- **Description**: Command executed when flow encounters an error
- **Example**:
    ```yaml
    hooks:
        onError: |
            echo "Flow failed: $ERROR_MESSAGE"
            ./cleanup.sh
            ./send-alert.sh "Flow failed"
    ```

**Complete Example**:

```yaml
hooks:
    onStart: |
        echo "Starting flow for task: ${{ task.id }}"
        ./setup-logging.sh

    onComplete: |
        echo "Flow completed successfully"
        ./cleanup.sh
        ./notify-success.sh

    onError: |
        echo "Flow failed with error"
        ./rollback.sh
        ./notify-failure.sh
```

### Available Context in Hooks

Hooks have access to:

- Environment variables for task context
- Flow inputs via environment variables
- Step outputs (in `onComplete` and `onError`)

---

## Additional Types

### RetryConfig

Automatic retry configuration for transient failures.

```typescript
{
	maxAttempts: number; // Max retry attempts
	backoff: 'linear' | 'exponential'; // Backoff strategy
}
```

**Example**:

```yaml
retry:
    maxAttempts: 3
    backoff: exponential
```

### StepContext

Additional context to provide to steps.

```typescript
{
  files?: string[];  // Glob patterns for files to include
  previousOutputs?: string[];  // Step IDs whose outputs to include
  taskMetadata?: string[];  // Task metadata keys to include
}
```

**Example**:

```yaml
context:
    files: ['src/**/*.ts', 'tests/**/*.test.ts']
    previousOutputs: [analyze, lint]
    taskMetadata: [projectName, priority, assignee]
```

### StepContract

Input/output validation rules.

```typescript
{
  preProcess?: {
    required?: string[];  // Required input variables
    validateInputs?: Record<string, ValidationRule[]>;
  };
  postProcess?: {
    required?: string[];  // Required output variables
    validateOutputs?: Record<string, ValidationRule[]>;
  };
}
```

**Example**:

```yaml
contract:
    preProcess:
        required: [version, environment]
        validateInputs:
            version:
                - type: pattern
                  value: '^[0-9]+\.[0-9]+\.[0-9]+$'
                  message: 'Must be semantic version'
    postProcess:
        required: [deploymentUrl, status]
        validateOutputs:
            status:
                - type: enum
                  value: ['success', 'failed', 'pending']
```

### ValidationRule

Validation rule configuration.

```typescript
{
  type: 'required' | 'pattern' | 'min' | 'max' | 'minLength' | 'maxLength' | 'enum' | 'custom';
  value?: any;  // Rule-specific value
  message?: string;  // Custom error message
}
```

**Examples**:

```yaml
# Pattern validation
- type: pattern
  value: '^[a-z0-9-]+$'
  message: 'Must be lowercase alphanumeric with hyphens'

# Range validation
- type: min
  value: 1
  message: 'Must be at least 1'
- type: max
  value: 100
  message: 'Must be at most 100'

# Length validation
- type: minLength
  value: 3
- type: maxLength
  value: 50

# Enum validation
- type: enum
  value: ['staging', 'production']
  message: "Must be 'staging' or 'production'"
```

---

## Summary

This reference covers all fields in the Flow schema based on TypeScript types. For practical examples, see:

- **Quick Start**: `.flow/flows.yml` for real-world flow examples
- **Validation Examples**: Search for `validation-error-*` and `validation-correct-*` flows in `flows.yml`
- **Pattern Examples**: Search for `test-diamond`, `test-fork`, `test-loop`, `data-*` flows

For questions about specific use cases, refer to the Quick Start Guide or examine existing flows in the repository.
