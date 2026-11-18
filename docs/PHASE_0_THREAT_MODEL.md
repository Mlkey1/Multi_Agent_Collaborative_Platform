# Phase 0 Threat, Safety, and Limitation Register

This register is the security and reliability baseline for the multi-agent platform. It records the control that will be implemented and the evidence required before the relevant phase is accepted.

| ID | Threat / failure | Impact | Required control | Residual limitation / evidence |
|---|---|---|---|---|
| T-01 | Prompt injection in web pages, files, or user-supplied artifacts | Agent follows untrusted instructions or leaks data | Treat retrieved text as data; label source boundaries; require coordinator review before plan changes; never grant tools from content | Model-level resistance is imperfect. Injection replay tests are required. |
| T-02 | Secret leakage through prompts, logs, artifacts, or error messages | API key or private data exposure | Environment/secret store only; redact known key patterns; payload allow-list; never log authorization headers | Redaction cannot prove a secret was never inferred. Add secret-canary tests. |
| T-03 | Cross-agent workspace read/write | Confidentiality loss and invalid collaboration | Per-agent Docker mount; canonicalize paths; deny `..`, symlink escapes, and foreign workspace IDs; exchange only through published artifacts | Docker Desktop settings affect the boundary. Run positive and negative access tests. |
| T-04 | Host command or path injection | Arbitrary code execution or data loss | Structured subprocess arguments; no shell interpolation; timeout, output, process, CPU, memory, and network limits; approval for destructive actions | A misconfigured host-process fallback is not accepted as isolation. |
| T-05 | Malicious or accidental `git push`, delete, or publication | Irreversible external change | HITL approval with target, diff, and scope; default deny; audit approval decision | Human can approve a bad action. Preserve the exact approval context. |
| T-06 | Memory poisoning or stale experience | Repeated bad strategy and unsafe behavior | Append-only evidence; schema validation; confidence and source event IDs; pending review queue; rollback by superseding record | Retrieval quality needs scenario tests; no self-editing of prompts or permissions. |
| T-07 | Event tampering or incomplete audit trail | Metrics and review cannot be trusted | Append-only JSONL, event IDs, schema version, trace IDs, atomic writes, replayable metrics | Local filesystem permissions are the initial trust boundary; add hash chaining if needed. |
| T-08 | Provider outage, timeout, or malformed stream | Stalled run or partial output | Cancellation and deadlines; bounded retries; provider-neutral error states; resumable run; fake provider contract tests | Provider availability remains external. Do not silently switch to a forbidden provider. |
| T-09 | Tool failure or conflicting agent conclusions | Incorrect final artifact | Explicit `failed`/`needs_review` states; reviewer task; conflict message; no completion until acceptance criteria pass | Models may miss a conflict; retain evidence and expose unresolved items. |
| T-10 | Ambiguous user request | Wrong scope or unsafe action | Coordinator asks via `human_ask` and pauses; store answer as an event; do not infer high-impact constraints | Adds latency; the pause must be visible and resumable. |
| T-11 | Network-sourced false or outdated evidence | Incorrect report or investment/news advice | Source URLs, retrieval time, quote/snippet, confidence, fact-check role, and human-visible uncertainty | No source is guaranteed current; reports must distinguish fact, inference, and unknown. |
| T-12 | HTML artifact script/style injection | Browser-side code execution or misleading presentation | Self-contained HTML allow-list; no remote scripts, forms, or navigation; sanitize generated content; review before publication | Browser behavior still varies; open in an isolated profile during tests. |
| T-13 | Run cancellation or process crash | Lost work and inconsistent state | Atomic event writes, checkpointed task graph, idempotent handlers, `resume` command, recovery test | A crash during an external side effect can require human reconciliation. |
| T-14 | Metric gaming by marking partial work complete | Inflated completion rate | Derive metrics only from state-change and artifact-review events; separate required subtasks from overall objective | Acceptance criteria quality still matters; keep the task graph reviewable. |

## Non-goals and explicit limitations

- The system does not guarantee model truthfulness or eliminate prompt injection.
- The Phase 0 design does not claim that an ordinary Windows process is a sandbox.
- No OpenAI or Anthropic compatibility layer will be added as a hidden fallback.
- Binary document generation (PDF, DOCX, PPT) is out of scope. HTML is allowed only for the explicitly specified semiconductor-slide task.
- The exact Pi dependency cannot be verified offline and is a Phase 1 entry gate; inventing a version would make the design misleading.

## Required security evidence by phase

| Phase | Evidence |
|---|---|
| 1 | Provider allow-list test, secret-redaction test, event schema validation, and resumable fake-provider run |
| 2 | HITL ambiguity/approval/rejection tests, valid task-state transition tests, and message trace |
| 3 | Cross-workspace denial, traversal/symlink denial, command timeout, network denial, and destructive-tool approval tests |
| 4 | Memory poisoning, rollback, stale-memory, and Task 1 → Task 2 reuse tests |
| 5 | Event replay reproduces completion/time metrics and detects missing events |
| 6–7 | All Mid-Test scenarios plus cancellation, provider outage, tool failure, conflict, invalid output, and closed-test replay |

