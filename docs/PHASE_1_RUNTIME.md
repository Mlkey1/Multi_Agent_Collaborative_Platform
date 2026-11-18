# Phase 1 Runtime Skeleton

Status: implemented and smoke-tested. This phase creates teams, role sessions, and recoverable runs; it does not yet implement the task graph, tools, sandbox enforcement, or live provider calls.

## What is implemented

- src/pi_adapter/pi-adapter.ts is the only Pi import boundary. It pins the SDK at @earendil-works/pi-coding-agent@1.5.2, creates sessions with all Pi built-in tools disabled, and reopens persisted session files.
- src/domain/contracts.ts defines the project-owned event, role, run, task-state, and message types.
- src/events/event-log.ts writes one JSON event per line under runs/<run_id>/events.jsonl and can replay events.
- src/runtime/phase-one-runtime.ts creates a stable run/team record, one private workspace per role, one Pi session per role, and resumable state under runs/<run_id>/state.json.
- src/providers/provider.ts defines the provider-neutral contract. src/providers/fake-provider.ts gives deterministic local responses and makes no network calls.
- src/config/runtime-config.ts defines the root, Pi root, model, and provider allow-list without storing secrets.
- src/gateway/pi-gateway.ts is the project-owned gateway used by the CLI; it keeps transport code separate from the runtime.
- src/cli.ts exposes run, resume, and status commands. The later HITL, task graph, tool, and report commands use the same run/event boundary.

## Usage

~~~powershell
npm install
npm run typecheck
npm test
npm run build

$env:MACS_ROOT = "$pwd\.local"
node --import tsx src/cli.ts run demo-team scenario-1 "Create a test run"
node --import tsx src/cli.ts status <run-id>
node --import tsx src/cli.ts resume <run-id>
~~~

The runtime does not send a prompt to a live model. The Pi SDK session is created with noTools: all; a provider key and provider adapter are required before model execution is enabled.

## Validation evidence

- npm run typecheck passes.
- npm test passes 4 tests: deterministic fake-provider behavior, create/persist/resume of two Pi role sessions, provider allow-list enforcement, and Gateway wiring.
- npm run build passes.
- Direct CLI smoke test creates a four-role run with 5 events, reports running, resumes it, and reports 10 events.

## Known limitations carried into Phase 2

- The event log is append-only at the application boundary but does not yet have hash chaining or multi-process locking.
- The runtime uses generic demonstration roles; scenario loader integration comes next.
- No scheduler, delegation policy, HITL state machine, tool registry, or Docker enforcement is active yet.
- The maintained package is a major-version upgrade from the original 0.73.1 baseline; the adapter boundary limits the current source change to the package import, but future Pi API changes still require adapter-level verification.
- The migrated production dependency graph currently reports zero vulnerabilities with npm audit; this does not replace the project's provider allow-list, sandbox tests, or runtime security review.
