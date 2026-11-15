# Phase 1 Runtime Skeleton

Status: implemented and smoke-tested. This phase creates teams, role sessions, and recoverable runs; it does not yet implement the task graph, tools, sandbox enforcement, or live provider calls.

## What is implemented

- src/pi_adapter/pi-adapter.ts is the only Pi import boundary. It pins the SDK at @mariozechner/pi-coding-agent@0.73.1, creates sessions with all Pi built-in tools disabled, and reopens persisted session files.
- src/domain/contracts.ts defines the project-owned event, role, run, task-state, and message types.
- src/events/event-log.ts writes one JSON event per line under runs/<run_id>/events.jsonl and can replay events.
- src/runtime/phase-one-runtime.ts creates a stable run/team record, one private workspace per role, one Pi session per role, and resumable state under runs/<run_id>/state.json.
- src/providers/provider.ts defines the provider-neutral contract. src/providers/fake-provider.ts gives deterministic local responses and makes no network calls.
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
- npm test passes 2 tests: deterministic fake-provider behavior and create/persist/resume of two Pi role sessions.
- npm run build passes.
- Direct CLI smoke test creates a four-role run with 5 events, reports running, resumes it, and reports 10 events.

## Known limitations carried into Phase 2

- The event log is append-only at the application boundary but does not yet have hash chaining or multi-process locking.
- The runtime uses generic demonstration roles; scenario loader integration comes next.
- No scheduler, delegation policy, HITL state machine, tool registry, or Docker enforcement is active yet.
- npm marks the approved @mariozechner/pi-* package family deprecated in favor of @earendil-works; the dependency remains pinned because the requester selected the approved package, and the adapter keeps migration localized.
- npm audit currently reports 10 transitive vulnerabilities (2 moderate, 8 high) for the installed dependency graph. They were not auto-fixed because changing the pinned Pi graph would invalidate the approved runtime baseline; review and update the dependency pin before release.
