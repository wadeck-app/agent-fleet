# Markdown in the logs and detail pages

Messages are rendered by the dsl-ui `Markdown` node (`$type: Markdown`, dsl-ui >= 2026.11.29-429, the build that adds `maxChars`). The module no longer ships its own component; the old `flow:MarkdownText` is gone.

## Where it is used

| Place                                                               | Props                                         |
| ------------------------------------------------------------------- | --------------------------------------------- |
| `execution-logs-page.yaml`, table row panel                         | `text`, `maxHeight: 30rem`, `maxChars: 20000` |
| `execution-detail-page.yaml`: waiting, paused, cost notes           | `text`, `maxChars: 20000`                     |
| `LogLine.tsx` (`flow:LogStream` markdown panel), imports `Markdown` | same as the table row panel                   |

Safety (raw HTML as text, http/https/mailto links only, images off, copy button on code fences) is owned by dsl-ui: see its `Markdown.tsx` and tests. Over `maxChars`: first 20 000 characters, then a "Show more (N more characters)" toggle.

## Logs page wiring

The route (`LogMessageDisplay.ts`) adds three fields per line: `preview` (one line, 200 characters max, the table cell), `expandable`, `markdown`.

- Expandable: messages starting with `[rendered prompt]`, any multi-line message, any message cut in the preview.
- `markdown`: a prompt as is; other messages inside a code fence so their lines are kept.
- The view sets `expansionCondition: expandable` so other rows have no chevron.

## Build

`manifest.json` `dslLib.shared` ranges must not exceed the build the app-core server serves (pinned in `manifest.test.ts`). They still say `>=2026.11.6-307-0`: raise them to 429 once the server serves it: an older shell has no `maxChars` (unverified what it does with the key).
