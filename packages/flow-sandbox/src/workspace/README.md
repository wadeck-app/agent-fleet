# workspace

Host and sandbox paths: translation, host path format, mounts, workspace eligibility, tool store redirection, and facts about the host.

- `HostEnvironment.ts`: The real user directories a wrapper's own `sbx` and `aws` children need (the sbx login state and the AWS SSO session live there), for a daemon that was started with an ISOLATED home (live checks,...
- `HostFacts.ts`: What the prerequisite check needs to know about the machine it runs on (injected so tests run both platforms anywhere).
- `HostPathFormatter.ts`: Puts a host path in the form `sbx.exe` can open.
- `PathTranslator.ts`: Maps host paths to the paths the sandbox sees and back, and guarantees that every path stays inside the two mounts: the run workspace and its `.meta` directory.
- `RunMounts.ts`: The two mounts of a run's sandbox: exactly its workspace and its `.meta` directory, nothing else (sibling runs stay invisible).
- `SandboxableWorkspace.ts`: Which workspaces a sandboxed worker accepts, and where the run's `.meta` is.
- `ToolStoreRedirect.ts`: Puts each tool's session store under `<meta>/sessions/<tool>` so the session survives the sandbox and can be resumed from a new one (verified for claude, opencode and codex, see the research...
