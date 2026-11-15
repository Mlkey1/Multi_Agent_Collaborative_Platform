# Phase 0 Design Freeze

Status: **implemented as a design baseline; one external dependency decision remains gated**  
Date: 2026-11-15  
Scope: the Evolutionary Multi-Agent Collaboration System described by the course specification and the three Mid-Test scenarios.

## 1. Decisions and gates

| ID | Decision | Baseline | Status / evidence |
|---|---|---|---|
| D-001 | Runtime boundary | All Pi-specific code is isolated behind `pi_adapter`. Business modules use project interfaces only. | **Accepted**. The exact Pi package/version is the only unresolved external dependency and must be recorded in `package-lock.json` before Phase 1 implementation. |
| D-002 | Host runtime | Node.js 24.15.0 LTS line, TypeScript, and a CLI-first entry point. | **Accepted locally**: `node --version` returned `v24.15.0`. |
| D-003 | LLM policy | DeepSeek is the default provider; HKGAI is the supported alternative. OpenAI and Anthropic providers, configuration keys, and fallback paths are forbidden. | **Accepted**. Provider adapters expose one internal contract and never expose secrets to events or prompts. |
| D-004 | Provider contract | Internal request/response types are provider-neutral: model, messages, tools, temperature, cancellation, usage, finish reason, and error. Provider-specific HTTP/auth/streaming code stays in `llm_provider`. | **Accepted**. Keys are read only from environment/secret storage at runtime. |
| D-005 | UI | CLI with `run`, `reply`, `approve`, `cancel`, `resume`, `status`, and `report` commands. Human responses are events, so a paused run can be resumed. | **Accepted**. No complex frontend is planned. |
| D-006 | Sandbox | Docker container per agent/run, non-root user, read-only image, agent workspace mounted read/write, network disabled by default, CPU/memory/process/time limits. | **Accepted with limitation**: Windows Docker Desktop configuration must be validated in Phase 3; an ordinary host process is development-only and cannot be reported as full isolation. |
| D-007 | Memory | Append-only JSONL experiences plus `preferences.json`, `summaries.md`, and `pending_updates.jsonl` under `memory/<team_id>/<agent_id>/`. Retrieval starts with deterministic lexical matching; a vector index is optional later. | **Accepted**. Long-term updates require schema validation and review; system prompts and permissions never self-edit. |
| D-008 | Team continuity | A stable `team_id` is created once per scenario and reused for Task 1 and Task 2. Each role has a stable `agent_id`, private workspace, memory, and recoverable session. | **Accepted**. |
| D-009 | Roles | Generic capabilities are `coordinator`, `researcher`, `builder`, `reviewer`, and `release`; scenario files map these capabilities to the four required roles. | **Accepted**. The Mid-Test role prompts remain source data, not hard-coded logic. |
| D-010 | Artifacts | Default document outputs are UTF-8 Markdown or TXT. The securities Task 2 explicitly requires browser slides, so a UTF-8 `.html` artifact is the sole documented exception; PDF/DOCX/PPT and binary office formats remain rejected. | **Accepted as a scenario compatibility rule**. HTML is treated as plain text and is validated for self-contained, safe presentation output. |
| D-011 | Git | `main` is the release branch. Work uses `phase/<number>-<topic>` or `feat/<topic>` branches; commits use `type(scope): summary`. Every phase has at least one reviewable commit. | **Accepted**. The repository was initialized for the Phase 0 commit; subsequent phases use reviewable commits. |
| D-012 | Time and IDs | Store UTC RFC 3339 timestamps; generate UUIDv4 IDs for runs, tasks, messages, events, artifacts, and approvals. Display local time only in the CLI. | **Accepted**. |

The Pi package/version cannot be truthfully frozen from this offline workspace: the package is not installed and the registry query did not return a version. This is a deliberate gate rather than an invented version. Phase 1 starts by resolving the package, recording the exact version and integrity hash, and adding a lockfile. No business module may import Pi before that gate is closed.

## 2. System boundary

```mermaid
flowchart TD
  H[Human / CLI] --> G[Gateway]
  G --> C[Coordinator]
  C --> TG[Task graph + scheduler]
  C <--> B[Message bus]
  C --> R[Role sessions]
  R --> P[Tool policy]
  P --> S[Private Docker sandbox]
  R <--> M[Agent memory]
  C --> A[Artifact exchange]
  C --> Q[HITL state machine]
  G --> E[Event log + Harness]
  E --> X[Metrics + report]
  R --> L[DeepSeek / HKGAI adapter]
  L --> API[Allowed provider API]
```

The gateway owns human interaction and run recovery. The coordinator owns planning and delegation. Role sessions cannot read another role's private directory; they receive only published artifacts and messages. The event log is the audit source, while metrics and reports are derived views that can be recomputed.

## 3. Internal contracts

### 3.1 Event envelope

Every persisted event is one JSON object per line:

```json
{
  "event_id": "uuid",
  "event_type": "run_started",
  "occurred_at": "2026-11-15T23:00:00Z",
  "run_id": "uuid",
  "team_id": "scenario-1-team",
  "task_id": "uuid-or-null",
  "actor_id": "human|coordinator|agent-id|system",
  "trace_id": "uuid",
  "payload": {},
  "schema_version": 1
}
```

Required event types are `run_started`, `run_paused`, `run_resumed`, `task_created`, `task_assigned`, `task_state_changed`, `message_sent`, `tool_called`, `tool_result`, `approval_requested`, `approval_resolved`, `artifact_published`, `memory_retrieved`, `memory_update_proposed`, `run_completed`, `run_failed`, and `run_cancelled`.

### 3.2 Task and message state

Task states are `queued`, `blocked`, `awaiting_human`, `running`, `needs_review`, `completed`, `failed`, and `cancelled`. A state transition is valid only if the previous state and the actor are recorded in an event.

Messages use one of `group_message`, `direct_message`, `delegation`, `tool_result`, `approval_request`, `artifact_published`, or `run_event`. Each message carries `run_id`, `team_id`, `sender_id`, `recipient_id` (or `group_id`), `task_id`, timestamp, and either inline content or an artifact reference.

### 3.3 Tool policy

The first tool registry contains `web_search`, `file_read`, `file_write`, `file_update`, `file_delete`, `code_write`, `code_test`, `code_execute`, `git_status`, `git_diff`, `git_commit`, `git_push`, `artifact_publish`, `artifact_read`, `human_ask`, and `human_approve`. Each registration declares input/output schema, role permissions, workspace scope, timeout, output limit, network requirement, audit fields, and whether HITL approval is required.

`file_delete`, `git_push`, external publication, and any operation that changes data outside the run require an approval event. Path normalization rejects absolute paths outside the assigned workspace and all traversal attempts.

## 4. Scenario configuration

The three Mid-Test directories are loaded as configuration. A scenario has a stable name, four role definitions, Task 1 and Task 2 prompts, and acceptance criteria. The loader must not contain scenario-specific execution branches. Task 2 is submitted to the same `team_id` after Task 1 has produced a completed or explicitly reviewed artifact.

The securities Task 2 HTML slides are validated as UTF-8 text, require no remote script or stylesheet, and are published as an artifact reference. This preserves the course task while keeping the platform free of binary document generation.

## 5. Metrics and acceptance

The Harness computes, from events only:

- required-subtask completion rate = completed required subtasks / total required subtasks × 100;
- overall objective success as a separate boolean;
- elapsed execution time = final accepted output timestamp − task allocation timestamp;
- human-wait time, retry time, per-subtask duration, tool failure rate, delegation count, and artifact review outcome.

Reports include the event log path, task graph, conversation index, artifact manifest, failures, human interventions, memory reads, proposed updates, and the exact calculation inputs. A report is invalid if it relies on a model-provided completion claim without matching events.

## 6. Phase 1 entry gate

Phase 1 may begin after the following are true:

1. The exact Pi package/version and integrity hash are recorded in a lockfile.
2. DeepSeek or HKGAI credentials are available outside the repository, or a deterministic local fake provider is selected for contract tests.
3. The repository is initialized and the Phase 0 documents are committed.
4. The Docker isolation check is run on the target machine, with any Windows limitation recorded.
5. The team confirms whether HTML remains the explicit securities-scenario exception.

