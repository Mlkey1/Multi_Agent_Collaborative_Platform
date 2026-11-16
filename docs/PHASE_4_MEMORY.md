# Phase 4 Memory and Evolution

Status: **implemented and tested**.

`src/memory/memory-store.ts` stores memory under `memory/<team_id>/<agent_id>/`. Each agent has independent `experiences.jsonl` and `pending_updates.jsonl` files. A proposal contains the task type, input summary, strategy, tools, result, failure reason, feedback, applicability, confidence, and source event ID.

The update path is deliberately reviewable:

1. `propose()` validates the record and appends a pending proposal.
2. `retrieve()` reads only approved experiences and emits `memory_retrieved`.
3. `review()` changes a pending proposal to approved or rejected. Only approval appends to `experiences.jsonl`.

`PhaseTwoRuntime` exposes `memoryFor()`, `retrieveMemory()`, `proposeMemoryUpdate()`, `reviewMemoryUpdate()`, and `recordExperience()`. The team ID is the continuity boundary, so separate Task 1 and Task 2 runs with the same team ID share reviewed experience while keeping each run's audit events separate.

The implementation is deterministic and local. It uses bounded lexical matching instead of a vector database, which keeps the evidence reproducible before live provider credentials are available. It does not change role prompts or permissions automatically.

Validation: `npm.cmd test` includes a Task 1 → Task 2 continuity test and confirms a rejected proposal is absent from long-term retrieval.
