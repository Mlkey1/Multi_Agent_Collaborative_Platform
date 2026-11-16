# Phase 2 Collaboration Core

Status: **implemented and smoke-tested**. This phase adds the model-independent collaboration state machine on top of the phase-one run/session boundary.

## Implemented components

- `src/collaboration/message-bus.ts` persists direct and group messages in `runs/<run_id>/messages.jsonl` and emits `message_sent` events.
- `src/collaboration/task-graph.ts` persists tasks in `runs/<run_id>/tasks.json`, validates dependencies, records assignments, and enforces task-state transitions.
- `src/collaboration/delegation-policy.ts` selects owners by declared capabilities and prevents roles without delegation authority from assigning work.
- `src/collaboration/scheduler.ts` runs ready tasks only after dependencies complete. The executor is injected, so the phase-two tests use fixed messages and no model call.
- `src/collaboration/hitl-state-machine.ts` persists pending approvals in `runs/<run_id>/approvals.json` and emits approval request/resolution events.
- `src/collaboration/phase-two-runtime.ts` composes the components, pauses the run while approval is pending, moves the task to `awaiting_human`, and resumes queued work only after approval.
- `PiGateway.openCollaboration(runId)` exposes the phase-two runtime without leaking Pi SDK types into collaboration code.

## Fixed-message validation

`npm test` passes seven tests covering:

1. deterministic fake-provider behavior;
2. phase-one session persistence and recovery;
3. provider allow-list enforcement;
4. Gateway wiring;
5. persisted direct and group messages;
6. capability-based delegation, dependency scheduling, and task handoff messages;
7. HITL pause, approval, and resume state transitions.

No live model request or API key is required. A task executor is passed into the scheduler as a test seam; the DeepSeek/HKGAI provider adapters can be connected after the collaboration contracts are stable.

## State and event evidence

One run now has these machine-readable records:

```text
runs/<run_id>/state.json
runs/<run_id>/events.jsonl
runs/<run_id>/messages.jsonl
runs/<run_id>/tasks.json
runs/<run_id>/approvals.json
```

Every message, task creation/assignment/state change, and approval request/resolution is also appended to `events.jsonl`, so later Harness metrics can be recomputed from the event source.

## Explicit boundary

This phase does not grant tools, execute arbitrary code, implement Docker isolation, or call a live provider. Those are phase-three or provider-integration work and remain behind the existing adapter and policy boundaries.
