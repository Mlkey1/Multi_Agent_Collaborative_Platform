# Phase 6 and 7 acceptance record

## Phase 6: Mid-Test regression

The regression entry point loads every scenario directory under `Mid_Test`, ignores archive metadata, initializes the four configured roles, and runs Task 1 and Task 2 with the same `team_id`. `src/scenarios/scenario-loader.ts` parses role prompts and task prompts without scenario-specific execution branches. `MidTestRunner` accepts any `LlmProvider` through `ScenarioModelExecutor`; the default executor uses the configured DeepSeek, HKGAI, or deterministic fake provider.

Each task creates a persisted run, task graph, group/direct messages, Markdown or static HTML artifact, memory continuity record, event-sourced metrics, and Markdown report. Task 2 receives the team continuity entries produced by Task 1. A provider failure propagates and fails the run; it is never replaced by another provider.

Run all supplied scenarios with:

```text
npm.cmd run cli -- mid-test Mid_Test
```

Run the required live provider contract separately after injecting credentials into the process environment:

```text
npm.cmd run test:provider-live
```

## Phase 7: closed Test Set preparation

`loadFinalTestSet()` accepts a versioned JSON dataset containing arbitrary cases, roles, and at least two tasks per case. `runFinalTestSet()` uses the same scenario runner and does not branch on Mid-Test IDs. `freezeConfig()` and `verifyFrozenConfig()` persist a SHA-256 configuration boundary. `collectPerformanceBaseline()` stores recomputable run metrics, and `replayRun()` regenerates a report from `events.jsonl`.

The final run package should preserve:

- the frozen configuration and dataset hash;
- every run's `events.jsonl`, task graph, messages, artifacts, and report;
- `performance-baseline.json` with task completion and execution time;
- replay output produced from the event log after deleting generated reports.

The final closed test set is intentionally supplied at execution time. No Mid-Test scenario identifier is required by the final-test loader or runner.
