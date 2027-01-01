import { EventsDocumentation } from '../events/EventsDocumentation';
import { StepRecordDocumentation } from '../record/StepRecordDocumentation';
import { SecretsDocumentation } from '../secrets/SecretsDocumentation';
import { VersionsDocumentation } from '../versions/VersionsDocumentation';
import { ProjectsDocumentation } from './ProjectsDocumentation';
import { SubStepWavesDocumentation } from './SubStepWavesDocumentation';

/**
 * Flow Capabilities Generator
 *
 * Generates a structured Markdown document describing all flow engine capabilities.
 * Used as context injected into an AI agent prompt (FlowDesignerAgent) so it
 * understands what the flow engine supports.
 *
 * No runtime reflection -- structure is hardcoded mirroring types.ts.
 */
export class FlowCapabilitiesGenerator {
	private readonly secretsDocumentation = new SecretsDocumentation();
	private readonly subStepWavesDocumentation = new SubStepWavesDocumentation();
	private readonly eventsDocumentation = new EventsDocumentation();
	private readonly stepRecordDocumentation = new StepRecordDocumentation();
	private readonly versionsDocumentation = new VersionsDocumentation();
	private readonly projectsDocumentation = new ProjectsDocumentation();

	/**
	 * Generate a structured Markdown document describing all flow engine capabilities.
	 *
	 * @returns Markdown string ready for injection into an AI prompt
	 */
	generate(): string {
		return [
			this.generateHeader(),
			this.generateStepTypes(),
			this.subStepWavesDocumentation.generate(),
			this.generateVariableTypes(),
			this.generateTemplateSyntax(),
			this.generateWorkspaceModes(),
			this.generateStatusTransitions(),
			this.generateInterventionTypes(),
			this.generateFeedbackAndRetrospectiveAPIs(),
			this.secretsDocumentation.generate(),
			this.eventsDocumentation.generate(),
			this.stepRecordDocumentation.generate(),
			this.versionsDocumentation.generate(),
			this.projectsDocumentation.generate(),
		].join('\n\n');
	}

	private generateHeader(): string {
		return `# Flow Engine Capabilities

This document describes all capabilities supported by the flow engine.
Use it to design valid flows when responding to user requests.`;
	}

	private generateStepTypes(): string {
		// @formatter:off
		const TMPL = '${{';
		return `## Section 1: Step Types

Each step has a \`type\` discriminator and inherits base fields from \`BaseFlowStep\`:
- \`id\` (string, required) -- unique identifier within the flow
- \`name\` (string, required) -- human-readable label
- \`context\` -- optional: \`files\` (glob patterns), \`previousOutputs\` (step IDs), \`taskMetadata\` (keys)
- \`output\` -- map of variable names to extraction configs (pattern, from, transform, default)
- \`depends\` -- list of step IDs that must complete before this step runs
- \`when\` -- conditional expression (evaluated to boolean); step is skipped if false
- \`skipOnLoop\` -- skip this step when a feedback loop is triggered (useful for one-time setup)
- \`retry\` -- \`{ maxAttempts, backoff: 'linear' | 'exponential' }\`
- \`onFailure\` -- feedback loop config: \`{ goto, maxIterations, resetOnSuccess, addComment }\`
- \`retry\`, \`onFailure\` and the re-run of a \`parent:\` step only apply to the step's own failures (script exit code, model validation). An engine failure (silent worker past \`queue.stepSilenceLimitSeconds\`, lost worker) is not retried because the step may already have had an effect: it fails the execution, and its parent, with the real error.
- \`contract\` -- \`{ preProcess: { validateInputs, required }, postProcess: { validateOutputs, required } }\`
- \`requires\` (list of strings, optional) -- what the worker must guarantee: keywords (\`sandbox\`) or \`key=value\` (\`fs=confined\`). Also allowed at flow level (\`requires:\` next to \`profile:\`), where it applies to every step, injected ones included; a step's entries are added to the flow's. Every entry must be met (AND, equality only; no \`a|b\`, no ranges). Guarantees are declared by the worker sources, not the worker labels. A source that declares guarantees is requirement-only: it never receives a step that requires nothing, only steps whose requirements it fully guarantees, and its workers do not count against \`queue.concurrency\`. \`flow validate\` offline is syntax only (an unknown key is accepted); the daemon checks the key at run start. A missing guarantee waits \`worker.boundStepWaitSeconds\` then fails; it fails at once when no declared source provides it
- \`placements\` (map name -> list of requirements, flow level, optional) and \`placement\` (string, optional) -- named \`requires\` lists. \`placement: <name>\` at flow level is the default of every step (injected ones included); a step's \`placement\` REPLACES that default for the step (flow and step \`requires\`/\`profile\` are still added). Entries follow the \`requires\` syntax; the map and each list must be non-empty. An unknown name fails validation (offline too) with a did-you-mean; a step added while the flow runs cannot carry \`placement\`. Guarantees are checked at run start, as for \`requires\`
- \`profile\` (string, optional) -- a named set of requirements, at flow level (every step, injected ones included) and per step; it is added to the \`requires\` of the same scope (union, AND). Built-in profiles: \`agent\` (\`fs=confined\`, \`env=clean\`), \`inspect\` (agent + \`fs=readonly-enforced\`; no source declares that guarantee yet, so a run using it is refused at start), \`untrusted-code\` (agent + \`ports=private\`), \`hermetic-test\` (untrusted-code + \`clean=run\`). An unknown name fails validation (offline too) with a did-you-mean; whether a worker source guarantees what the profile expands to is checked at run start, so a profile no declared source can meet refuses the run. Model steps (injected ones too) implicitly require \`agent\` when a declared worker source that serves the project of the run guarantees all of it (a source serves every project unless its entry has a \`projects\` option, then only the listed ones; no opt-out then; script steps get only what they declare); without such a source they run as before and \`flow run\` warns once per model step; the daemon decides this at run start and the run record keeps it, \`flow validate\` says nothing about it. \`workerType\` was removed (a flow that still sets it, or a stored version that does, is refused): write \`requires: [sandbox]\` or \`profile: <name>\`

### model

Executes an AI model with a prompt. Supports template variable interpolation in the prompt.

\`\`\`yaml
type: model
model: sonnet | haiku | opus
prompt: |
  Analyze the following: ${TMPL} inputs.description }}
  Previous result: ${TMPL} steps.previous.outputs.result }}
\`\`\`

Key fields:
- \`model\` (string, optional) -- model identifier for the chosen provider (e.g. \`claude-3-5-haiku\`, \`anthropic/claude-3-5-sonnet\`)
- \`provider\` (string, optional) -- AI CLI provider: \`claude\` (default), \`opencode\` or \`codex\`
- \`prompt\` (string, required) -- prompt template with \`${TMPL} }}\` variable interpolation
- \`contextLimit\` (integer >= 30000, optional, claude only) -- tokens at which Claude auto-compacts the context; approximate upper bound. Rejected with \`session.mode: compact\` or an explicit \`CLAUDE_CODE_AUTO_COMPACT_WINDOW\`
- \`session\` (\`{ continue, mode }\`, optional) -- resume the session of an earlier model step of the SAME run (no resume across runs, no session id). \`continue\` is that step's id (put it in \`depends\`); \`mode\` is required: \`append\` (same session), \`fork\` (copy of the session; claude only, falls back to append with a warning) or \`compact\` (append with auto-compaction; not codex). The step fails if the named step left no session id
- \`subStepFeedbackPrompt\` (string, optional) -- wrapper for the message delivering failed sub-step feedback into this step's resumed session when it is re-run because a \`parent:\` sub-step failed (the \`prompt\` is not re-sent then). Must reference the sub-step feedback template variable; defaults to a built-in wrapper
- \`subStepStrategy\` (\`restart-on-first-failure\` (default) | \`wait-all\` | \`waves\`, optional) -- how this step reacts to failing \`parent:\` sub-steps (\`waves\`: see "Sub-step waves" below). \`flow validate\` warns (exit 0) when a \`wait-all\` parent has a sub-step that \`depends\` on a sibling sub-step: if the sibling fails, the dependent is settled as not run
- \`onCompact\` (\`{ command, timeout? }\`, optional, claude only) -- shell command run on each compaction (success, failed, thrashing). Gets the event as JSON on stdin and \`FLOW_COMPACT_*\` env vars. Observer only: a non-zero exit or a timeout (seconds, default 30) warns and never fails the step

Shell of the \`bash\` tool (\`opencode\`, Windows): the claude provider's bash tool is real bash, but opencode defaults to PowerShell 5.1 (\`curl\` is \`Invoke-WebRequest\`, \`VAR=1 cmd &\` is rejected, files written through PowerShell get a UTF-8 BOM). On Windows flow therefore sets \`SHELL\` to the Git Bash it finds (\`FLOW_BASH_PATH\`, else the standard Git for Windows locations) for opencode model steps; a \`SHELL\` in the flow or step \`env\` wins, and the daemon's own \`SHELL\` is never forwarded. When Git Bash is not found nothing is guessed: the step stays on PowerShell, a warning is logged, and \`flow validate\` warns (exit 0) -- install Git for Windows or set \`FLOW_BASH_PATH\` / \`env.SHELL\`. Not applicable on Linux/macOS.

### script

Executes a shell command or script in the workspace.

\`\`\`yaml
type: script
script: |
  npm test
  echo "Tests done"
workingDir: ./packages/my-package
env:
  NODE_ENV: test
captureOutput: true
\`\`\`

Key fields:
- \`script\` (string, required) -- shell command(s) to execute
- \`workingDir\` (string, optional) -- working directory for execution; relative to the workspace root, an absolute path replaces the workspace (the flow-level \`workingDir\` is the default)
- \`env\` (Record<string, string>, optional) -- environment variables
- \`captureOutput\` (boolean, optional) -- whether to capture stdout/stderr
- \`shell\` (\`bash\` | \`cmd\` | \`pwsh\`, recommended) -- execution shell; omitting it makes the shell depend on the platform and line count
- \`strict\` (boolean, optional, default \`true\`, bash only) -- bash steps run with \`bash -e -u\`: a failing command mid-script or an unset variable fails the step (BEHAVIOUR CHANGE: before, only the last command's exit code counted). Set \`strict: false\` to restore the old behaviour. \`pipefail\` is not enabled; add \`set -o pipefail\` in the script to opt in. Setting \`strict\` on \`shell: cmd|pwsh\` is a validation error
- \`host\` (boolean, optional, script steps only) -- \`host: true\` asks the worker to run this script on its own machine instead of in its isolation. A worker that isolates (a sandbox) runs every script in the VM by default; \`host: false\` is that default, spelled out. Write the literal \`true\` or \`false\`: a string or a template (\`\${{ ... }}\`) is a validation error, the marker is a fact of the definition. On any other step type it is an error. Injected steps can never carry \`host\` (provideSteps refuses them): they run in the run's confinement. A host script runs with the user's rights on files an agent may have written, so \`flow validate\` warns (\`HOST_SCRIPT_WITH_MODEL_STEPS\`) when the flow also has a model step: remove \`host: true\`, or keep it only when the script does not read files an agent wrote
- \`timeout\` (number of seconds, optional, no default) -- wall-clock limit for the script. When it elapses the script and every process it started (its whole process tree: a test server, a browser) are killed (SIGTERM, 5 s grace, then SIGKILL; on Windows always immediate) and the step fails with a message naming the limit; it is a normal step failure, so \`retry\` and \`onFailure\` apply. Without \`timeout\` there is no limit: a script that prints keeps the step alive (output counts as a sign of life for the daemon's \`stepSilenceLimitSeconds\` watchdog), a silent one is failed as stalled by that watchdog. Note: model steps use minutes, script steps seconds. A process the script started that holds its output open after the script ended does not delay the step (it resolves about 2 s after the script exits, with a note in stderr)

### subflow

References and executes another flow (composition). Enables reuse and modularity.

\`\`\`yaml
type: subflow
flowId: my-other-flow
inputs:
  description: ${TMPL} inputs.description }}
  context: ${TMPL} steps.gather.outputs.context }}
workspaceStrategy: inherit | separate
allowRecursion: false
\`\`\`

Key fields:
- \`flowId\` (string, required) -- ID of the flow to execute
- \`inputs\` (Record<string, string>, required) -- template inputs passed to the subflow
- \`workspaceStrategy\` (\`'inherit' | 'separate'\`, optional, default: \`inherit\`) -- whether to share workspace
- \`output\` -- map of variable names to template strings extracting from subflow outputs
- \`allowRecursion\` (boolean, optional) -- must be explicitly \`true\` to allow a flow calling itself

### user_intervention

Pauses flow execution and waits for user interaction. Can be non-blocking with a timeout.

\`\`\`yaml
type: user_intervention
interventionType: approval | question | choice
blocking: true
timeout:
  minutes: 60
  onTimeout: fail | continue | default
  defaultValue: ~
\`\`\`

Key fields:
- \`interventionType\` (required) -- \`approval\`, \`question\`, or \`choice\`
- \`blocking\` (boolean, default: \`true\`) -- whether to pause flow until user responds
- \`timeout\` -- optional: \`{ minutes, onTimeout: 'fail' | 'continue' | 'default', defaultValue }\`
- \`approval\` -- config for approval type: \`{ title, description, allowReject }\`
- \`question\` -- config for question type: \`{ question, responseType: 'text' | 'number' | 'boolean', validation }\`
- \`choice\` -- config for choice type: \`{ question, options: [{ id, label, description }], allowMultiple }\``;
		// @formatter:on
	}

	private generateVariableTypes(): string {
		return `## Section 2: Variable Types

All 20 supported \`VariableType\` values:

### Base types (legacy, always supported)
| Type | Description |
|------|-------------|
| \`string\` | Single-line text value |
| \`number\` | Floating-point number |
| \`boolean\` | True/false value |
| \`object\` | Arbitrary JSON object |

### Text types
| Type | Description |
|------|-------------|
| \`text\` | Multi-line text (textarea) |
| \`url\` | URL with protocol validation |
| \`markdown\` | Markdown-formatted text, rendered in UI |

### Number types
| Type | Description |
|------|-------------|
| \`integer\` | Whole number only |
| \`percentage\` | Number between 0 and 100 |
| \`duration\` | Time duration with unit (seconds/minutes/hours/days) |

### Selection types
| Type | Description |
|------|-------------|
| \`enum\` | Single selection from a predefined list |
| \`multi-enum\` | Multiple selections from a predefined list |

### File types
| Type | Description |
|------|-------------|
| \`file\` | File path, optionally filtered by extension |
| \`folder\` | Directory path |

### Date types
| Type | Description |
|------|-------------|
| \`date\` | Date value (YYYY-MM-DD) |
| \`datetime\` | Date and time value (ISO 8601) |

### Code types
| Type | Description |
|------|-------------|
| \`regex\` | Regular expression pattern |

### Structure types
| Type | Description |
|------|-------------|
| \`array\` | Ordered list of values (configurable item type) |
| \`keyvalue\` | Key-value pairs (map/dictionary) |

### Security types
| Type | Description |
|------|-------------|
${SecretsDocumentation.PASSWORD_TYPE_ROW}

### Business types
| Type | Description |
|------|-------------|
| \`priority\` | Priority level: \`low\`, \`medium\`, \`high\`, or \`critical\` |`;
	}

	private generateTemplateSyntax(): string {
		// @formatter:off
		const TMPL = '${{';
		return `## Section 3: Template Syntax

Templates use GitHub Actions-style syntax: \`${TMPL} expression }}\`.

### Accessing step outputs
\`\`\`
${TMPL} steps.<stepId>.outputs.<variableName> }}
\`\`\`
Example: \`${TMPL} steps.analyze.outputs.recommendation }}\`

### Execution context
\`${TMPL} context.executionId }}\` (id of the run, e.g. \`flow pause ${TMPL} context.executionId }}\` to pause itself), \`${TMPL} context.cwd }}\` (launch directory), \`${TMPL} context.workspaceDir }}\`, \`${TMPL} context.flowDir }}\` (directory of the flow file the run was loaded from, e.g. to call \`node "${TMPL} context.flowDir }}/lib/x.mjs"\`; usable in script text and \`env:\`, not in \`workspace:\`/\`requires\`/\`hostTools\`).

### Accessing step execution metadata
Every step populates a \`meta\` scope with execution metadata (strongly typed per step type).
\`\`\`
${TMPL} steps.<stepId>.meta.<field> }}
\`\`\`

**Script step meta fields:** \`exit_code\`, \`duration_ms\`

**Model step meta fields:** \`session_id\`, \`session_file\`, \`model\`, \`provider\`, \`ttft_ms\`,\`duration_ms\`, \`cost.input_tokens\`, \`cost.output_tokens\`, \`cost.usd\`, \`turns\`, \`tool_calls.total\`, \`files_written_count\`, \`end_reason\`

\`meta\` describes the LAST attempt of the step only (earlier attempts of a retried or relaunched step are kept in the execution record, not in templates). \`turns\`, \`tool_calls\`, \`files_written\` and \`files_written_count\` are absent when the provider cannot show them: no \`turns\` for codex, and files written through a shell (\`sed -i\`, redirects, scripts) are never listed. \`cost.reported: false\` means the provider gave no cost for the attempt and \`cost.usd\` is a placeholder 0. \`meta.cost\` is what the provider reported for that attempt, NOT the step total: claude reports a cumulative cost per session, so a relaunched step (same session) reports the cost of all its attempts so far in its last \`meta\`. The step total over all attempts is in the execution record (\`flow show\`, \`stepTotalCostUsd\` of the step events), see Section 10.

Examples:
- \`${TMPL} steps.generate.meta.session_id }}\` -- Claude session ID (for session continuation)
- \`${TMPL} steps.generate.meta.cost.usd }}\` -- cost in USD
- \`${TMPL} steps.run-tests.meta.exit_code }}\` -- script exit code

### Accessing flow inputs
\`\`\`
${TMPL} inputs.<variableName> }}
\`\`\`
Example: \`${TMPL} inputs.description }}\`

An input declared with \`default:\` that is not provided (\`-i name=value\`, or the \`inputs\` of a subflow step) takes its default before any template renders. A provided value always wins, an empty string included. Like a provided value, a default is text: \`default: 3\` renders as \`3\`. A \`password\` input keeps its own rule (its default is a secret reference). An input without a default that is not provided stays missing: \`${TMPL} inputs.name }}\` fails with "Property ... not found".

### Accessing task metadata
Not populated by the current daemon: \`task.*\` is always empty, so a step using it fails with "Property ... not found". Pass task data as inputs (\`flow run -i priority=high\`, read as \`${TMPL} inputs.priority }}\`).
\`\`\`
${TMPL} task.<property> }}
${TMPL} task.metadata.<key> }}
\`\`\`
Examples:
- \`${TMPL} task.priority }}\`
- \`${TMPL} task.metadata.ticketId }}\`

### Built-in transform functions (for output extraction)
Applied via the \`transform\` field in \`OutputVariableConfig\`:
- \`parseJSON\` -- parse JSON string to object
- \`parseYAML\` -- parse YAML string to object
- \`parseInt\` -- parse integer
- \`parseFloat\` -- parse float
- \`parseBoolean\` -- parse boolean
- \`trim\` -- strip whitespace
- \`toLowerCase\` / \`toUpperCase\` -- case conversion
- \`split\` -- split string to array

### Output extraction from user intervention responses
Use the \`from\` field to reference intervention response fields:
- \`from: intervention.approved\` -- whether the user approved
- \`from: intervention.comment\` -- optional comment from user
- \`from: intervention.answeredBy\` -- user who responded
- \`from: intervention.value\` -- the answer value (for question/choice types)`;
		// @formatter:on
	}

	private generateWorkspaceModes(): string {
		return `## Section 4: Workspace

Every flow MUST declare where its steps run with the \`workspace\` field (a flow without it is refused):

\`\`\`yaml
workspace: in-place
# or, with options validated by the provider:
workspace: { provider: pool, dir: D:/pool, prefix: repo-ws-, count: 4 }
\`\`\`

### Providers
| Provider | Folder | Options |
|----------|--------|---------|
| \`in-place\` | The project folder, shared with whoever else works there | \`dir\` (default: the project folder) |
| \`readonly\` | The project folder, shared and meant to be read only (advisory, nothing is enforced) | \`dir\` |
| \`worktree\` | A new git worktree and branch per run, removed at the end | \`baseDir\` (required, outside the project), \`prefix\` |
| \`pool\` | One free slot of a pool of prepared folders, claimed for the run and never deleted | \`dir\` + \`prefix\` + \`count\`, or \`slots\`; \`requireClean\` |

A named instance of the user's config can be used by its name (\`workspace: my-instance\`).

### Pool
- A run claims a free slot; when every slot is claimed the run WAITS (state \`waiting for workspace\`, no timeout, first come first served) and starts when one is released. \`flow cancel\` ends the wait.
- A slot is not synchronized by the provider: make the first step a script that does it. A dirty slot is reported in the log; \`requireClean: true\` skips dirty slots and fails when none is clean.
- The pool is prepared by hand or script first; the provider never creates it.

### Read-only workspace
- Model steps without \`tools\` get \`read\`, \`glob\`, \`grep\`; a model step declaring \`write\`, \`edit\` or \`bash\` makes the flow fail at validation or start, naming the step.
- Script steps and any \`bash\` tool can still write: it is intent, not isolation.

### Removed
The \`mode\` / \`gitStrategy\` / \`reusePolicy\` block is refused with a rewrite hint, except \`mode: manual\` which still runs as \`in-place\` with a deprecation warning. A failed provider (allocation, git) refuses the run with its message; it never continues in an empty directory.`;
	}

	private generateStatusTransitions(): string {
		return `## Section 5: Status Transitions

Configured via the optional \`statusTransitions\` field of a \`FlowDefinition\`.
Not applied by the current daemon: the field is validated and shown, but nothing changes a task status when a run ends. Whoever starts the run must do it, from the \`flow.execution.completed\` event.
Defaults: \`onSuccess -> review\`, \`onFailure -> changes_requested\`.

\`\`\`yaml
statusTransitions:
  onSuccess:
    task: review           # TaskStatus to apply on success
    ticket: in_progress    # TicketStatus to apply on the linked ticket
  onFailure:
    task: changes_requested
    ticket: todo
\`\`\`

Shorthand (task status only):
\`\`\`yaml
statusTransitions:
  onSuccess: review
  onFailure: changes_requested
\`\`\`

### TaskStatus values
\`backlog\`, \`refining\`, \`refined\`, \`prioritizing\`, \`todo\`, \`in_progress\`,
\`testing\`, \`review\`, \`reviewing\`, \`changes_requested\`, \`approved\`, \`merged\`,
\`blocked\`, \`cancelled\`, \`awaiting_user\`

### TicketStatus
Ticket statuses are project-configurable strings. Built-in defaults:
\`backlog\`, \`todo\`, \`in_progress\`, \`done\`, \`cancelled\`, \`pending_integration\`, \`integrated\``;
	}

	private generateInterventionTypes(): string {
		return `## Section 6: Intervention Types

Used in \`user_intervention\` steps. Three types are supported:

### approval
A yes/no decision from the user.
\`\`\`yaml
type: user_intervention
interventionType: approval
approval:
  title: "Approve the proposed changes?"
  description: "Review the diff above before approving."
  allowReject: true
\`\`\`
Output fields: \`intervention.approved\` (boolean), \`intervention.comment\` (string)

### question
A free-form text answer from the user.
\`\`\`yaml
type: user_intervention
interventionType: question
question:
  question: "What is the target branch for this PR?"
  responseType: text   # text | number | boolean
  validation:
    - type: required
    - type: pattern
      value: "^[a-z0-9/-]+$"
\`\`\`
Output fields: \`intervention.value\`, \`intervention.answeredBy\`

### choice
User picks from a list of predefined options.
\`\`\`yaml
type: user_intervention
interventionType: choice
choice:
  question: "Which deployment environment?"
  options:
    - id: staging
      label: Staging
      description: Deploy to staging environment
    - id: production
      label: Production
      description: Deploy to live environment
  allowMultiple: false
\`\`\`
Output fields: \`intervention.value\` (selected option id or array if \`allowMultiple\`), \`intervention.answeredBy\``;
	}

	private generateFeedbackAndRetrospectiveAPIs(): string {
		return `## Section 7: Flow Feedback & Retrospective APIs

These endpoints are available for capturing structured feedback after flow executions.

### Submit flow feedback
\`\`\`
POST /api/tickets/:ticketId/feedback
\`\`\`
Body:
\`\`\`json
{
  "rating": 4,           // integer 1-5
  "wentWell": ["clear prompt", "fast execution"],
  "wentWrong": ["output format unexpected"],
  "suggestions": ["add retry on parse error"]
}
\`\`\`

### Get all feedback for a flow
\`\`\`
GET /api/flows/:flowId/feedback
\`\`\`
Returns array of feedback entries for the given flow.

### Submit retrospective for a ticket
\`\`\`
POST /api/tickets/:ticketId/retrospective
\`\`\`
Body:
\`\`\`json
{
  "executionSummary": "Flow ran 3 steps, produced a PR",
  "wentWell": ["model step output was accurate"],
  "wentWrong": ["script step failed on first attempt"],
  "suggestions": ["add lint step before commit"]
}
\`\`\`

### Get retrospective for a ticket
\`\`\`
GET /api/tickets/:ticketId/retrospective
\`\`\`
Returns the retrospective for the given ticket execution.`;
	}
}
