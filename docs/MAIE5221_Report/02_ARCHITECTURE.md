# 2. System architecture

**MAIE5221 / ARIN5202 (L1) · Evolutionary Multi-Agent Collaboration System**

[Source snapshot · Web at d6f89fc](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07) · [Team workflow](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/web/team-workflow.ts) · [Collaboration tools](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/web/collaboration-tools.ts)

## 2.1 Design and control flow

The platform turns a human objective into a graph of assignments that a human can inspect, pause and revise. A local Node.js and TypeScript service owns the graph, messages, credentials, workspaces and event log. The model proposes actions through tool calls. The service checks each action against the caller, current task, permissions and approval state before dispatch. Stable identities let the same workflow support different domains. For example, the software and newsroom teams can give `reviewer` different instructions while retaining separate team histories.

```text
Human ── local UI ──┬── Direct chat ── intent and permission checks
                    └── Team objective ── coordinator creates tasks
                                                │
                                      human plan feedback
                                                │
                         ┌────── next ready task ◄────────────┐
                         │              │                    │
                         │      owner + reviewed memory      │
                         │              │                    │
                         │      model and allowed tools      │
                         │              │                    │
                         │      evidence and task state ─────┤ more work
                         │              │                    │
                         │      structured review ───────────┘ corrections
                         │              │ pass
                         │       final output ── human decision
                         │
                         └── events ── metrics, independent evaluation,
                                       experience proposals and review
```

**Figure 3.** The scheduler advances one ready task at a time. A clarification or sensitive operation can pause the active path. The event log records the transitions shown throughout the diagram.

## 2.2 Routing and human participation

In direct chat, a local greeting needs no model. A general question gets a tool-free answer. A lookup can use permitted read-only tools, and an explicit request to act can enable the matching action tools. A retrieved experience cannot authorize a new operation. In group work, the coordinator, researcher, builder and reviewer have stable IDs and configurable role prompts. Each agent sees group messages and its own directed conversations. The local operator can inspect the run history.

1. **Plan.** The coordinator reads the roster and uses `task_delegate` to create records with an owner, parent, dependencies and acceptance criteria. A task can require files or successful operations. A prose plan alone cannot launch work. The workflow pauses for human feedback.
2. **Schedule.** The scheduler selects the first ready task in persisted order. Agents may delegate further, discuss work through `team_message` and reassign queued work within their authority. A child depends on its caller and any declared existing prerequisites. Its owner starts after those prerequisites finish. This ordering trades parallel throughput for an explicit execution sequence.
3. **Resolve interruptions.** A clarification pauses execution until the human responds. An operator can requeue a failed stage. Checkpoints preserve partial text and tool progress. The runtime avoids blindly repeating a tool operation whose outcome is uncertain.
4. **Check and correct.** The reviewer calls `task_review` with evidence IDs and a verdict. A request for changes creates correction tasks tied to actual execution tasks. A new review follows. The scheduler limits the graph to 64 tasks and automatic review creation to five passes. Missing evidence or unresolved required work blocks final acceptance.
5. **Deliver.** Once review passes, the service records `final_output_generated` and requests a human decision. A request for revision returns the work to review. The system records acceptance separately, so time spent waiting after delivery remains measurable.

A cancelled required task remains an obligation. A replacement must explicitly reference it with `replaces_task_id` and retain its requirements. The metric counts the effective replacement once. An unfinished replacement still blocks delivery. This December change prevents unrelated later successes from clearing a cancellation. The November measurements retain their original task statuses.

For a booking application, a developer might delegate integration tests after writing the source. The tester can read the shared source and must supply fresh execution evidence. A successful test followed by a recorded source write or append invalidates that test for acceptance. This protects against stale tests. It still takes a suitable test case to detect a double booking.

[Task accounting](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/collaboration/required-tasks.ts) · [Execution checks](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/web/execution-evidence.ts) · [Review decisions](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/web/task-review.ts)

## 2.3 Memory and evolution

The platform separates **current task context**, including messages and published artifacts, from **reviewed experience** that can persist across runs. The earlier Mid-Test runner also passed a previous artifact and a handoff containing decisions and open issues to Task 2. That handoff can preserve a design choice even when the learning system records no experience.

| Stage | Mechanism | Safeguard |
|---|---|---|
| Retrieve | Query the JSONL experience store for the current team and agent. Score shared tokens, add two points for a task-type match and one per matching requested tool. Break ties by recency. | Only approved entries are eligible. The prompt carries at most three matches in 6,000 characters, labelled as historical data. |
| Distil | Use terminal events, tool outcomes and visible human feedback to propose a strategy, its result, failure reason, applicability and supporting event. | A proposal stays separate from reusable experience. |
| Review | A separate tool-free model context evaluates the proposed lesson. The runtime checks supporting event references and the proposal fingerprint. | A failed review cannot release an entry. The reviewer has no access to other agents’ private memories. |
| Retain | Save supported failure lessons after review. For team successes, wait for final human acceptance as well as model approval. | Rejected pending successes stay out of retrieval. A rejection may supply evidence for a separate failure lesson. |

This changes the examples supplied to later prompts while model weights remain fixed. During evaluation, a per-run policy can disable retrieval and learning together. Batch and memory condition determine the team namespace. Reusing one enabled team permits transfer within that batch, so unrelated scenarios should use separate batches.

[Memory store](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/memory/memory-store.ts) · [Context limits](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/memory/task-memory-context.ts) · [Learning and review](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/web/learning.ts)

## 2.4 Workspace isolation and external actions

Each agent receives `workspaces/<run>/<agent>/` with `input`, `work`, `output` and `temp`. The workspace manager validates relative paths and rejects traversal and symlink escapes. Code runs inside Docker with only that agent’s workspace mounted at `/workspace`. The default working directory is `/workspace/work`.

| Boundary | Enforcement and remaining exposure |
|---|---|
| Process | UID and GID 1000, read-only root, temporary `/tmp`, dropped capabilities, no privilege escalation and no network by default. Each container has one CPU, 512 MiB of memory and 64 processes. Requests allow at most 120 seconds and 1 MiB of combined output. Timeout cleanup targets the container. |
| Sharing | A teammate can explicitly read UTF-8 files under another member’s `work/` via `team_file_read`. Cross-agent reads of `input/`, `output/` and `temp/` are excluded from that tool. Published Markdown or text passes through the artifact exchange with access checks. Secrets must stay out of shared source. |
| Files and code | Document tools handle Markdown and plain text. Source tools can write programs and HTML source. The download view treats code as text. Dedicated deletion needs approval. Programs can still change files in their own writable mount. |
| Network and Git | Public search and fetch run through constrained service tools. Dedicated commit and push operations require human approval tied to the operation. The push path validates an HTTPS GitHub repository, enables networking for the Git command and supplies a command-scoped credential. Logs redact the credential. |
| Deployment | The Web service is a local single-user application. A lower-level host-process mode offers weaker isolation. Formal code evaluation should record the Docker image and use the Docker path. |

[Docker implementation](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/isolation/docker-sandbox.ts) · [Workspaces](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/isolation/workspace-manager.ts) · [Git tools](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/tools/git-tools.ts) · [Artifact exchange](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/isolation/artifact-exchange.ts)

## 2.5 Measurement and reproducibility

DeepSeek and HKGAI are the permitted backbones. A custom endpoint requires upstream verification. The offline provider supports infrastructure checks only. The harness reconstructs required-task counts, retries, tool failures, pauses and timing from append-only events. The batch runner stores the dataset digest, roles, model and tool settings. It retains run IDs so an interrupted batch can resume.

An independent tool-free evaluator receives the objective, criteria and bounded evidence from messages, artifacts and tool traces. It must cover every criterion exactly once, and each pass must cite known evidence. File assertions can check the actual saved content. Invalid or missing evidence references, an incomplete response or a fake provider leave the verdict unverified. Human acceptance, workflow state and independent quality therefore remain separate fields. A valid model verdict can still be wrong if the criteria omit part of the original goal.

[Metrics](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/harness/metrics.ts) · [Dataset runner](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/harness/dataset-runner.ts) · [Independent evaluator](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/harness/evaluate-run.ts)
