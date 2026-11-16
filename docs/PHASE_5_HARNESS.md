# Phase 5 Harness and Reports

Status: **implemented and tested**.

`src/harness/metrics.ts` recomputes metrics from `runs/<run_id>/events.jsonl`. Required task completion is the number of required tasks whose final state is `completed`, divided by the number of required tasks. Execution time runs from the first task assignment (falling back to `run_started`) to `run_completed` or `run_output_accepted`. The report also records overall success, human approvals and wait time, delegation count, tool failures, retries, per-task duration, and failure modes.

`RunHarness.generate(runId)` writes:

- `metrics.json` — machine-readable recomputed metrics;
- `conversation-index.json` — message IDs and routing metadata;
- `artifacts-index.json` — published artifact IDs, paths, and hashes;
- `report.md` — a human-readable summary with task and failure tables.

The generated report records `harness_report_generated`. `PhaseTwoRuntime.completeRun()` and `failRun()` provide explicit, persisted output acceptance and failure events. The CLI exposes `complete <run-id> [note]` and `report <run-id>`.

The event log is the source of truth. Deleting the generated report files does not change the measured result; the report can be generated again from the event stream.

Validation: `npm.cmd test` verifies a completed delegated task, report files, conversation indexing, and equality between report metrics and a fresh event-log recomputation.
