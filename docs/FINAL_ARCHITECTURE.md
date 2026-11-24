# Current system architecture

This document describes the implementation after autonomous delegation was introduced. Earlier phase documents are historical implementation notes; references there to a fixed four-stage pipeline or an HTML document exception are superseded here.

## Runtime and routing

The local HTTP UI and CLI use project-owned runtime, storage and provider modules. Four configurable specialists retain stable IDs (`coordinator`, `researcher`, `builder`, `reviewer`) so memory and old run records remain addressable. Their role names and prompts can differ by domain. DeepSeek and HKGAI are the real LLM backbones; `fake` is explicitly an offline infrastructure fixture, never evidence of task quality. Known OpenAI/Anthropic destinations and model names are rejected. A custom gateway's operator must still verify the actual backend; a provider label cannot certify a proxy's upstream model.

New team runs start with one planning task. The coordinator must create actual subtasks through `task_delegate`; prose assignments do not create tasks. Every delegated task has an owner, a parent, dependencies and concrete acceptance criteria. Specialists may delegate further work, send directed or group messages, and negotiate reassignment of queued work. Owners can modify their own queued tasks; the coordinator can modify any queued task. Delegation is available to all known team members and cannot target another team or an unknown identity.

The scheduler executes ready tasks serially, in persisted graph order. This is autonomous task routing, not parallel model execution. Each new subtask depends on its caller; callers must finish their own contribution before children execute and cannot claim the children have already finished. Existing dependency IDs are checked on creation. Since dependencies only refer to existing tasks, newly created tasks cannot introduce forward cycles. A run has at most 64 tasks. Once all required work finishes, a separate reviewer task checks the actual evidence. The reviewer can delegate corrections, which trigger another review pass after completion. There are at most five generated review passes. Open or failed required tasks prevent final acceptance. A cancelled required task also prevents acceptance unless a later required task has completed. Cancellation alone does not waive scope.

The model-visible tools are `task_list`, `task_delegate`, `task_reassign`, `task_cancel`, `team_message`, `team_file_read`, `artifact_publish` and `artifact_read`, plus user-enabled action tools. Every call shares the existing bounded tool loop, execution checkpoints and audit traces. An uncertain in-flight operation is not automatically replayed. `task_list` exposes the persisted graph, roster and published artifact IDs.

## Human participation

The plan is a proposal and always pauses for actual human feedback before execution. Ambiguous plans and `[[ASK_HUMAN]]` questions pause the current task; human answers requeue it. Single-agent chats now use the same clarification gate. Final team output pauses for acceptance or revision. Human rejection is a failure outcome, not successful completion.

Dedicated file deletion, Git commit and GitHub push tools bind single-use approvals to operation inputs and relevant version context. Sandbox commands can modify files inside their own private workspace; those local effects are not intercepted syscall-by-syscall by the file tool's approval gate. The protection boundary is the mounted private workspace, no default network and no inherited service credentials. Instructions require agents to ask before critical actions; this is distinct from the enforced tool approval mechanism.

## Private workspaces and public artifacts

Each agent owns `<root>/workspaces/<run>/<agent>/`, with `input`, `work`, `output` and `temp` directories. Relative paths are validated; traversal, absolute paths and symlink escapes are rejected. Docker mounts only that agent's workspace at `/workspace`. Default execution uses `/workspace/work`, a non-root UID, a read-only container root, no network, dropped capabilities, no privilege escalation, and CPU/memory/PID/time/output limits. A host-process development mode exists in the lower-level runtime and is degraded isolation; Web code execution explicitly uses Docker. Use Docker for course evaluation.

`team_file_read` can read another member's UTF-8 file under `work/`. The rest of a private workspace stays unreadable. A member must explicitly publish a `.md` or `.txt` file into the artifact exchange; readers are checked against sharing metadata. Working agents receive group messages and only directed messages they send or receive, not every teammate's private conversation. The local human UI can inspect its own run's conversation and generated files.

Document write/update and published document formats are strictly `.md` and `.txt`. Source-code tools may create HTML, Python and other code files. The human download view exports these as UTF-8 `.txt` with the original name retained (for example `index.html.txt`), never executes HTML, and excludes inputs, temporary files, hidden paths, binaries and files larger than 1 MiB. Root-level generated documents are included. PDF/Word/PowerPoint parsing and generation are not implemented.

## Memory and evolution

Each `(team_id, agent_id)` has separate JSONL proposals and approved experiences. Relevant reviewed memories are retrieved before a task and inserted as bounded historical data, not instructions. Actual terminal events and visible human feedback feed a model distillation request. An independent tool-free reviewer verifies cited event IDs and proposal fingerprints. Rejected or unreviewed proposals cannot be retrieved. Team success lessons require both independent model review and genuine final human acceptance; failures and final rejection produce evidence-backed lessons. The model weights are not trained.

Evaluation runs persist `run-policy.json`. With `memory_enabled:false`, both retrieval and task learning are disabled, not merely hidden in the UI. Benchmark arms have separate team IDs so baseline and learning histories do not mix. Enabled cases reuse earlier accepted cases in the same batch. Benefit must be measured using matched tasks and repeated trials, not asserted from memory storage alone.

## Tools and backbone

Action tools provide public Internet search/retrieval, file CRUD, source-code writing, Docker execution/testing, Git operations and approved GitHub push. Searches and fetches have input/output/network restrictions. The private sandbox has Python's standard library, Flask, Node and Git; arbitrary online package installation is not a supported dependency strategy. A shell exit status is execution evidence, not proof of business acceptance. External searches, real LLM calls and GitHub pushes still depend on service availability, credentials and operator approval.

## Metrics and evaluation

Append-only events are the source of truth. `RunHarness` recomputes workflow task completion, overall run state, final output generation time, acceptance time, human wait, delegations, retries, tool failures, per-task timing and memory update/retrieval counts. `final_output_generated` marks generation separately from later human acceptance.

`evaluateRun` makes a separate tool-free model request with the goal, required task criteria, bounded public messages, published artifacts and execution evidence. Responses must cover each criterion exactly once and cite known evidence IDs. Fake providers, malformed or truncated verdicts, missing criteria and fabricated citations produce `unverified`, never a pass. Optional deterministic file assertions check actual saved content. Quality completion and workflow state remain separate; an independent model verdict is fallible and is not human approval.

The dataset runner snapshots dataset hash, provider/model, roles and tool settings, creates resumable runs and emits batch JSON plus Markdown reports. It stops at human gates. Only a literal `plan_feedback` response supplied in the dataset can be submitted automatically. Tool approvals and final acceptance remain human actions. Resume the batch after those actions. Unverified cases never count as passed. Reports separate memory-enabled/disabled cases and expose retrieved/saved lessons and failures. Formal course results require the official dataset and real DeepSeek/HKGAI execution.

## UI and storage

Task cards show the actual graph, owner, parent, dependencies, state and acceptance criteria rather than four predetermined execution stages. Final output is labelled ready only when required work and final review finish. Metrics and independent evaluation are separate from human acceptance. Generated downloads, event logs and model tool traces share one records panel. A minimal dataset card imports configuration, starts/resumes batches and links cases to their normal approval UI.

Run records live under `<root>/runs/<run>/`; private workspaces under `<root>/workspaces/`; memories under the memory store's team/agent paths; batches under `<root>/evaluations/<batch>/`. Reports are plain Markdown; JSON/JSONL is internal configuration and machine-readable audit storage. The UI is local and single-user; it is not an Internet-facing multi-tenant service.


## Latency controls

Each active tool attempt allows at most six Internet searches and four page fetches, enforced within a batch as well as across model rounds. Exhausted retrieval tools are removed from subsequent model requests. Web-page excerpts sent back to the model are bounded separately from full saved traces, and shared tool instructions are sent once rather than repeated in every function description.

Enabling document/code writing also provides its corresponding append operation. Short model-generated chunks are recommended to reduce JSON-generation failures, but valid content is not rejected for exceeding 6000 bytes. The backend writes raw bytes in 64 KiB chunks; replacement writes use a temporary file and atomically replace the target only after the complete file is saved. This preserves multibyte UTF-8 characters even across chunk boundaries. `file_append` and `code_append` require the expected existing byte count; stale or repeated chunks fail rather than duplicating content. Write/append results include the resulting byte count. The resulting file has a 1 MiB maximum, checked before replacement or append. Invalid JSON is still rejected without executing its content.

Tool-generating turns use a 4096-token completion budget. After two invalid parameter batches, the final tool-free summary uses at most 1536 tokens and no automatic continuation. Normal successful long-text delivery retains bounded continuation and durable partial checkpoints. A tool-loop model invocation has a two-minute total deadline across transport retries; recovery summaries have a one-minute deadline. An active attempt stops initiating work after eight minutes (an already running tool may finish at its own timeout). Human wait is outside that active invocation.

The run's `activity.json` and lifecycle events record waiting, transport retry, continuation, summary and tool execution phases. The UI shows elapsed request time for team runs and single-agent chats. These limits bound redundant work; they do not guarantee a remote model's speed or completion of a large task within a single attempt. Restart the backend to apply changes to new calls; existing in-flight requests continue under their original code.


## Single-chat intent and execution evidence

Single-agent conversations do not inherit team-stage instructions as task authorization. Common standalone greetings receive a local brief response without model requests, tool execution, memory retrieval or experience learning. Other human messages route conservatively to ordinary conversation (no tools), explicit lookup (enabled read-only tools), or an explicit action (enabled execution tools). Role prompts, assistant claims and retrieved memory cannot authorize a new task. Short confirmations inherit intent only from a preceding human request; a new greeting resets to greeting behavior. Unrecognized or ambiguous requests default to conversation rather than file operations. Users can clarify an execution request in ordinary language; there is no additional permission dialog for an already explicit request.

A model tool call outside the permitted turn mode is rejected before dispatch, including unsolicited calls in a tool-free response. Source writes are stored under `work/` unless the path already begins with `work/`, `output/`, `input/`, or `temp/`. Code execution starts in that same `work/` directory, so a script path must not repeat the prefix. File reads still cannot treat the root directory as a readable file.

The tool executor checks the latest actual `code_test` outcome before accepting a textual completion. `code_execute` does not clear a failed test. If validation is still unsuccessful, the same attempt tells the model once to run `code_test` again with the container's real working directory and a zero-exit command. A later successful retest clears the failure. If that retest is missing or also fails, a factual summary of recorded files replaces an unsupported success report and the workflow remains failed/incomplete, in both single and team modes. This is a check of recorded execution results, not a general proof that every business requirement is correct.
