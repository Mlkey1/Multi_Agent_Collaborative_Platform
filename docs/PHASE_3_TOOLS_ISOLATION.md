# Phase 3 Tools and Isolation

Status: **implemented and security-tested**. This phase adds role-scoped tools, private workspaces, artifact exchange, approval-gated destructive operations, and a bounded code-execution adapter.

## Implemented components

- `src/tools/tool-registry.ts` declares each tool's input schema, output shape, required capabilities, timeout, output limit, network intent, and approval requirement. A role can call a tool only when its declared capabilities satisfy the definition.
- `src/tools/tool-service.ts` validates declared input schemas, dispatches file, artifact, code, and Docker Git tools, and writes `tool_called`/`tool_result` audit events. Denied and failed calls are also audited without recording input contents.
- `src/tools/web-search.ts` sends only to the fixed Bing public HTML endpoint after rejecting likely API keys, tokens, passwords, Windows/UNC paths, and common local Unix paths. Redirects may stay on bing.com. Query contents are not written to the event log.
- `src/isolation/workspace-manager.ts` creates `input`, `work`, `output`, and `temp` directories per agent and rejects absolute paths, empty paths, NUL bytes, and traversal outside the agent workspace.
- `src/isolation/artifact-exchange.ts` copies published artifacts into a run-scoped exchange directory, records SHA-256 metadata, verifies integrity on read, and allows only UTF-8 `.md`, `.txt`, and the explicit self-contained `.html` exception. The publisher and coordinator can read by default; other roles require an explicit `shared_with` grant. Active HTML elements, remote references, forms, and scripts are rejected.
- `src/isolation/host-process-sandbox.ts` runs a command without a shell, restricts the working directory, timeout, output bytes, and environment, and reports `degraded-host-process` isolation.
- `src/isolation/docker-sandbox.ts` is the preferred container adapter: `--network none`, read-only root, non-root UID, dropped capabilities, no-new-privileges, CPU/memory/process limits, a single agent-workspace bind mount, and forced cleanup on timeout.
- `PhaseTwoRuntime.openTools()` composes these components with the existing HITL state machine. Docker is the default sandbox; `MACS_SANDBOX=host` is an explicit development fallback. `file_delete`, `git_commit`, and `git_push` require an approved request with exact input/version context and a one-time consumption record; the internal artifact exchange does not require external-publication approval.

## Security validation

The portable suite runs fifteen tests (plus three skipped Docker-only tests), including:

- role capability denial for unauthorized code execution;
- path traversal rejection;
- text artifact publication and binary office-format rejection;
- code timeout and output/isolation reporting;
- destructive file deletion paused until human approval;
- all phase-one and phase-two persistence and collaboration checks.

With Docker enabled, `MACS_DOCKER_TEST=1 npm test` passes eighteen tests, including:

- non-root UID, read-only root, cgroup quotas, private bind mount, network denial, and API-key absence;
- descendant cleanup after timeout and Unicode output byte limits;
- private Git status/diff/commit with exact human approval context.

## Isolation limitation

The default runtime path uses Docker and the portable test helper explicitly selects the host adapter. Set `MACS_SANDBOX=host` only for development fallback, or set `MACS_DOCKER_IMAGE=<pinned-image-or-digest>` to select the image. The host adapter is not a complete security sandbox: network access, kernel-level isolation, process quotas, and filesystem ACL separation are not guaranteed. Its result records `degraded-host-process`.

The Docker smoke check on this workstation used Docker Server `29.8.0` and `node:24-bookworm-slim`; the container reported UID `1000` and a network connection under `--network none` failed as expected. The image must be pinned in a deployment configuration before final evaluation.

## Enabled boundary

The phase-three executor enables web search through the fixed, user-authorized endpoint, file read/write/update/delete, code write/test/execute, artifact publish/read, Git status/diff/commit in the Docker workspace, and the approval gate. `git_push` remains denied by the Docker network policy until a later phase defines an explicit reviewed network path.

Build the dedicated image with `docker build -t macs-sandbox:phase3 -f sandbox/Dockerfile .`. The CLI can then call an approved tool through `npm run cli -- tool <run-id> <agent-id> <tool> <json-input> [approval-id]`, and resolve a pending request with `npm run cli -- approve <run-id> <approval-id> approved "reason"`.
