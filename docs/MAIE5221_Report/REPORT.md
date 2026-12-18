# Evolutionary Multi-Agent Collaboration System

**MAIE5221 / ARIN5202 (L1) · Natural Language Processing**\
**Mid-Test project report · 18 December 2026**

[GitHub repository](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform) · [Integrated code](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07) · [Run evidence](EVIDENCE.txt)

## Abstract

We built a platform that lets agents divide work, share selected files and request human decisions. The central evaluation question was whether the tasks the agents chose to complete covered the user’s original objective. In six selected Web runs, the agents completed all 39 required stages. Five outputs received human acceptance, one remained pending and all six lacked an independent quality verdict. In one accepted case, research and risk reports were available but the requested presentation was missing from the export. The result shows why an evaluation must check the final artifact against the original request.

A separate HKGAI-V3 Mid-Test series recorded all three expected handoffs between paired assignments. The mean time from assignment to the final owner message was 74.575 seconds. The Web workflows included human decisions and multiple stages. Their two complete generation timelines averaged 37.25 minutes. One reviewed lesson addressed empty model responses. The records support continuity and a change in stored experience, while the effect on later performance remains open.

**Contents**\
[1. Codebase and commit verification](#1-complete-codebase-and-commit-verification)\
[2. System architecture](#2-system-architecture)\
[3. Test results and performance](#3-test-results-and-performance-report)

## 1. Complete codebase and commit verification

**GitHub repository** — <https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform>

**Implementation for review** — [main branch](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/main) · [pinned source tree](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07) · [Web commit history](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commits/Web/)

The default `main` branch includes the TypeScript application, evaluation harness and published run records from `Web` through `d6f89fcecc4e282246b95a0665c8ba0f3ba66d07`. The [develop branch](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/develop) preserves the earlier scenario runner. The two screenshots capture the branch layout before integration, when `main` still pointed to `4e3283f`.

### 1.1 Development record

At capture time, the five remote branch heads contained **34 distinct commits** dated 4 November through 14 December 2026. The table uses the author strings stored in Git. The third column counts commits touching `src/`, `test/` or `web/` across all five heads, including work on feature branches. A commit touching several paths counts once. Scope and diffs provide the substantive evidence behind these counts.

| Git author | Author dates in 2026 | Code or test commits / all | Examples of work |
|---|---|---:|---|
| Mikey | Nov 4–23 | 4 / 7 | [Workspace and model workflows](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/25d5911), [delegation and evaluation](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/0ea60a4), [six-run export](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/f8aebd0) |
| beifang | Nov 15–17 | 11 / 13 | [Collaboration runtime](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/e58a2cc), [tools and isolation](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/8a54daa), [reviewed memory and metrics](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/62b2da2), [scenario runner](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/1db14ec) |
| CHEN Ziyang | Nov 17–Dec 14 | 9 / 9 | [Experience retrieval](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/bd8f42a), [Web learning](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/ad1c13d), [test evidence and rework](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/e8c790c), [replacement accounting](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/d6f89fc) |
| diego-pang | Nov 19–24 | 2 / 4 | [Approved GitHub push](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/b470efb) on the feature branch and [latency controls](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/b5951f5) on Web |
| diego | Nov 25 | 1 / 1 | [Team source-file access and search changes](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/9bfbdfe) |

The two histories share implementation content. For example, `src/collaboration/message-bus.ts` and `src/collaboration/scheduler.ts` have identical Git blob IDs on `develop` and `Web`. Git records the earlier work on `develop` separately from its appearance on `Web`. The graph does not show a merge between these roots.

### 1.2 Commit-history screenshots

**Figure 1. Integrated application and Git push work.** The graph includes the default branch, the November evaluation exports and the December revisions to verification, recovery and metrics.

![Git history for Web, main and feature/git-push with hashes, dates, authors and subjects](figures/web-history.png)

**Figure 2. Runtime and memory development.** The second graph follows the runtime from the design baseline through isolation, providers and the Mid-Test harness into the memory feature branch.

![Git history for develop and feature/memory-loop with hashes, dates, authors and subjects](figures/runtime-history.png)

These browser screenshots show the unedited UTF-8 output from Git in a bare clone made before integration. Each row gives the short object ID, author date, author and original subject. The captures retain the original languages and branch labels. The following read-only commands reproduce the two views in that clone.

```sh
git log --graph --decorate=short --date-order --date=short --format='%h %ad %<(12)%an %s%d' Web feature/git-push
git log --graph --decorate=short --date-order --date=short --format='%h %ad %<(12)%an %s%d' develop feature/memory-loop
git shortlog -sn --all
git shortlog -sn --all -- src test web
```

**Scope of attribution.** The history shows work by multiple authors over several weeks. Git author names alone cannot establish the course roster or whether `diego` and `diego-pang` identify one person. Some contributions are concentrated in a few days. These records establish the dates and code changes shown, but cannot establish sustained participation by every enrolled member throughout the half-semester.

---


## 2. System architecture

[Source snapshot · Web at d6f89fc](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07) · [Team workflow](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/web/team-workflow.ts) · [Collaboration tools](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/web/collaboration-tools.ts)

### 2.1 Design and control flow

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

### 2.2 Routing and human participation

In direct chat, a local greeting needs no model. A general question gets a tool-free answer. A lookup can use permitted read-only tools, and an explicit request to act can enable the matching action tools. A retrieved experience cannot authorize a new operation. In group work, the coordinator, researcher, builder and reviewer have stable IDs and configurable role prompts. Each agent sees group messages and its own directed conversations. The local operator can inspect the run history.

1. **Plan.** The coordinator reads the roster and uses `task_delegate` to create records with an owner, parent, dependencies and acceptance criteria. A task can require files or successful operations. A prose plan alone cannot launch work. The workflow pauses for human feedback.
2. **Schedule.** The scheduler selects the first ready task in persisted order. Agents may delegate further, discuss work through `team_message` and reassign queued work within their authority. A child depends on its caller and any declared existing prerequisites. Its owner starts after those prerequisites finish. This ordering trades parallel throughput for an explicit execution sequence.
3. **Resolve interruptions.** A clarification pauses execution until the human responds. An operator can requeue a failed stage. Checkpoints preserve partial text and tool progress. The runtime avoids blindly repeating a tool operation whose outcome is uncertain.
4. **Check and correct.** The reviewer calls `task_review` with evidence IDs and a verdict. A request for changes creates correction tasks tied to actual execution tasks. A new review follows. The scheduler limits the graph to 64 tasks and automatic review creation to five passes. Missing evidence or unresolved required work blocks final acceptance.
5. **Deliver.** Once review passes, the service records `final_output_generated` and requests a human decision. A request for revision returns the work to review. The system records acceptance separately, so time spent waiting after delivery remains measurable.

A cancelled required task remains an obligation. A replacement must explicitly reference it with `replaces_task_id` and retain its requirements. The metric counts the effective replacement once. An unfinished replacement still blocks delivery. This December change prevents unrelated later successes from clearing a cancellation. The November measurements retain their original task statuses.

For a booking application, a developer might delegate integration tests after writing the source. The tester can read the shared source and must supply fresh execution evidence. A successful test followed by a recorded source write or append invalidates that test for acceptance. This protects against stale tests. It still takes a suitable test case to detect a double booking.

[Task accounting](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/collaboration/required-tasks.ts) · [Execution checks](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/web/execution-evidence.ts) · [Review decisions](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/web/task-review.ts)

### 2.3 Memory and evolution

The platform separates **current task context**, including messages and published artifacts, from **reviewed experience** that can persist across runs. The earlier Mid-Test runner also passed a previous artifact and a handoff containing decisions and open issues to Task 2. That handoff can preserve a design choice even when the learning system records no experience.

| Stage | Mechanism | Safeguard |
|---|---|---|
| Retrieve | Query the JSONL experience store for the current team and agent. Score shared tokens, add two points for a task-type match and one per matching requested tool. Break ties by recency. | Only approved entries are eligible. The prompt carries at most three matches in 6,000 characters, labelled as historical data. |
| Distil | Use terminal events, tool outcomes and visible human feedback to propose a strategy, its result, failure reason, applicability and supporting event. | A proposal stays separate from reusable experience. |
| Review | A separate tool-free model context evaluates the proposed lesson. The runtime checks supporting event references and the proposal fingerprint. | A failed review cannot release an entry. The reviewer has no access to other agents’ private memories. |
| Retain | Save supported failure lessons after review. For team successes, wait for final human acceptance as well as model approval. | Rejected pending successes stay out of retrieval. A rejection may supply evidence for a separate failure lesson. |

This changes the examples supplied to later prompts while model weights remain fixed. During evaluation, a per-run policy can disable retrieval and learning together. Batch and memory condition determine the team namespace. Reusing one enabled team permits transfer within that batch, so unrelated scenarios should use separate batches.

[Memory store](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/memory/memory-store.ts) · [Context limits](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/memory/task-memory-context.ts) · [Learning and review](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/web/learning.ts)

### 2.4 Workspace isolation and external actions

Each agent receives `workspaces/<run>/<agent>/` with `input`, `work`, `output` and `temp`. The workspace manager validates relative paths and rejects traversal and symlink escapes. Code runs inside Docker with only that agent’s workspace mounted at `/workspace`. The default working directory is `/workspace/work`.

| Boundary | Enforcement and remaining exposure |
|---|---|
| Process | UID and GID 1000, read-only root, temporary `/tmp`, dropped capabilities, no privilege escalation and no network by default. Each container has one CPU, 512 MiB of memory and 64 processes. Requests allow at most 120 seconds and 1 MiB of combined output. Timeout cleanup targets the container. |
| Sharing | A teammate can explicitly read UTF-8 files under another member’s `work/` via `team_file_read`. Cross-agent reads of `input/`, `output/` and `temp/` are excluded from that tool. Published Markdown or text passes through the artifact exchange with access checks. Secrets must stay out of shared source. |
| Files and code | Document tools handle Markdown and plain text. Source tools can write programs and HTML source. The download view treats code as text. Dedicated deletion needs approval. Programs can still change files in their own writable mount. |
| Network and Git | Public search and fetch run through constrained service tools. Dedicated commit and push operations require human approval tied to the operation. The push path validates an HTTPS GitHub repository, enables networking for the Git command and supplies a command-scoped credential. Logs redact the credential. |
| Deployment | The Web service is a local single-user application. A lower-level host-process mode offers weaker isolation. Formal code evaluation should record the Docker image and use the Docker path. |

[Docker implementation](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/isolation/docker-sandbox.ts) · [Workspaces](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/isolation/workspace-manager.ts) · [Git tools](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/tools/git-tools.ts) · [Artifact exchange](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/isolation/artifact-exchange.ts)

### 2.5 Measurement and reproducibility

DeepSeek and HKGAI are the permitted backbones. A custom endpoint requires upstream verification. The offline provider supports infrastructure checks only. The harness reconstructs required-task counts, retries, tool failures, pauses and timing from append-only events. The batch runner stores the dataset digest, roles, model and tool settings. It retains run IDs so an interrupted batch can resume.

An independent tool-free evaluator receives the objective, criteria and bounded evidence from messages, artifacts and tool traces. It must cover every criterion exactly once, and each pass must cite known evidence. File assertions can check the actual saved content. Invalid or missing evidence references, an incomplete response or a fake provider leave the verdict unverified. Human acceptance, workflow state and independent quality therefore remain separate fields. A valid model verdict can still be wrong if the criteria omit part of the original goal.

[Metrics](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/harness/metrics.ts) · [Dataset runner](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/harness/dataset-runner.ts) · [Independent evaluator](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/src/harness/evaluate-run.ts)

---

## 3. Test results and performance report

### 3.1 Findings and study design

The Mid-Test exposed a gap between completing the planned work and satisfying the original request. In the six selected Web runs, the team completed **39 of 39 required stages** and received human acceptance for **5 of 6 outputs**. The archive contains no independent quality verdict for any of the six requests. The semiconductor team illustrates the gap particularly well. It completed research, risk analysis and review, yet the archived deliverables contain no browser-ready slide deck.

The Mid-Test covers three four-role teams. Each receives a second request after its first assignment. The software team extends a booking system, the newsroom moves from campus reporting to fact-checking, and the fund team moves from a simulated portfolio to industry analysis. We examined two sets of records separately.

| Evidence | Selection and purpose | Limits |
|---|---|---|
| A · 17 November | Three completed same-team pairs from the local Mid-Test archive. Provider events identify HKGAI-V3. These runs measure artifact generation, retry behavior and continuity. | The earlier runner assigned one required task per request. Its automated checks do not establish human or independent acceptance. |
| B · 22–23 November | The latest exported Web run per task category, including a paused run. These records describe multi-stage delegation, waiting, review and learning. | This is a selected snapshot. The export omits the full model configuration, host, image digest and exact execution revision. The two detailed financial records have the same IDs as entries in the six-run snapshot. They count once. |

The two workflows differ in scope and human involvement. Pooling them would double-count the six objectives. Comparing their durations as a speedup would also confound the model, tool use, waiting and review. The December source snapshot describes the later design. These November observations cannot establish its performance.

### 3.2 Metric definitions

- **Required-task completion rate** equals completed required tasks divided by all required tasks in the recorded graph, multiplied by 100. The aggregate uses summed counts. A stage such as planning counts when the graph marks it required.
- **Request completion** records the number of top-level workflows that reached completion. **Human acceptance** requires an actual recorded human decision. A pending request remains in the denominator.
- **Verified goal completion** requires independent evidence for the original objective and required criteria. We give the counts of passed, failed and unverified outcomes separately. Missing verdicts cannot be counted as passes or interpreted as observed failures.
- **Execution time** starts at the first assignment and ends at generation of the final output. It includes retries and any intervening waits. For A, the final owner message is the earliest recorded full output and serves as a proxy. For B, the explicit generation event is available in two detailed exports. We also report time through acceptance and recorded human wait. Missing endpoints are excluded from the corresponding time summary.

### 3.3 A · Live HKGAI Mid-Test

The matched scenario reports identify six run IDs. We checked the final owner messages, publication events and run metrics, then compared each saved artifact’s SHA-256 against its index and publication record. All six digests matched. The table gives elapsed seconds from assignment. The final column measures through automatic completion by the runner.

| Team and request | Required | Output (s) | Published (s) | Completed (s) |
|---|---:|---:|---:|---:|
| Software · booking system | 1/1 | 194.465 | 194.481 | 194.493 |
| Software · usage dashboard | 1/1 | 71.411 | 71.428 | 71.437 |
| Newsroom · campus news | 1/1 | 34.207 | 34.223 | 34.234 |
| Newsroom · detector fact-check | 1/1 | 29.520 | 29.532 | 29.540 |
| Fund · investment proposal | 1/1 | 44.720 | 44.735 | 44.746 |
| Fund · semiconductor slides | 1/1 | 73.127 | 73.140 | 73.148 |
| **Total** | **6/6** | **447.450** | **447.539** | **447.598** |

All six requests produced artifacts and reached automatic completion without a terminal crash. Mean time to the output message was **74.575 s**, with a median of **58.066 s**. Mean time through completion was **74.600 s**. These sums cover the task intervals only. They exclude gaps between assignments.

**Recovery cost.** The first booking call returned invalid JSON after 120.160 s. The retry took 74.275 s and finished normally. The failed attempt alone consumed 26.9% of the six tasks’ combined output time. All six final responses ended with `finish_reason=stop`. The twelve tool operations comprised one write and one publication per request, with no recorded tool failures.

**What the checks missed.** Each task recorded a delegation, a group message and one owner response. The logs contain no subsequent QA exchange, human clarification or code-test call. The dashboard design used static navigation, leaving the requested interactive date filtering unproven. The newsroom and fund artifacts contained no traceable HTTP or HTTPS source URLs. The semiconductor output included introductory prose and a Markdown fence before the HTML. A successful file check therefore says little about browser usability or factual accuracy.

### 3.4 B · Multi-agent Web runs

[Six-run snapshot](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/evaluation/latest-six-run-summaries-20261123) · [Detailed financial runs](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/evaluation/completed-runs-20261122)

The time columns use minutes. Each wall-time observation covers assignment through the completed run’s endpoint. The fact-check’s recorded wait covers closed intervals only. Its pending acceptance has no known end time.

| Request | Required | Human decision | Wall (min) | Wait (min) | Tool failures / calls | Retries |
|---|---:|---|---:|---:|---:|---:|
| Booking system | 7/7 | Accepted | 74.50 | 11.81 | 12/127 | 3 |
| Usage dashboard | 9/9 | Accepted | 68.67 | 6.76 | 39/263 | 5 |
| Campus news | 7/7 | Accepted | 38.63 | 6.32 | 4/118 | 1 |
| Detector fact-check | 6/6 | Pending | — | 8.29 | 7/93 | 1 |
| Investment proposal | 6/6 | Accepted | 42.24 | 1.86 | 7/75 | 7 |
| Semiconductor analysis | 4/4 | Accepted | 33.71 | 5.53 | 6/44 | 3 |
| **All six** | **39/39** | **5 accepted** | **5 timed** | **40.57** | **75/720** | **20** |

**Completion.** Required-stage completion was **100%**. Workflow completion and human acceptance were both **83.33%** at export. The sixth run was awaiting a decision. None of the six was recorded as terminally failed. Independent results were **0 passed, 0 failed, 6 unverified**. The six records therefore give no estimate of independent correctness.

**What `unverified` means.** The platform can ask a separate model to check the original objective and each required criterion against the available evidence. The [report generator](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/blob/0ea60a44a367a937a433b77f9956f4a111ce9957/src/harness/run-harness.ts#L145-L147) displays `unverified` when it has no evaluation result. The evaluator also uses that status when it cannot produce a valid decision. Both fund reports show `unverified` even in the numerical quality field, indicating that the report generator had no evaluation record available. The other four summaries do not identify the cause. Human acceptance can coexist with either situation.

**Wall time.** The five completed workflows took **257.75 min** in total, with a mean of **51.55 min** and a median of **42.24 min**. The five runs contained 32.27 min of recorded human wait, or 12.5% of their wall time. That leaves 225.48 min for model requests, tools, retries and orchestration. The open run is excluded from both sides of this calculation. Totals use the underlying millisecond values.

**Time to final output.** The two complete timelines support the course’s requested endpoint directly. The other four summaries lack a generation timestamp. Their wall times cannot fill this gap.

| Detailed run | Assignment to output (s) | Assignment to acceptance (s) | After output (s) |
|---|---:|---:|---:|
| Investment proposal | 2,516.788 | 2,534.242 | 17.454 |
| Semiconductor analysis | 1,953.113 | 2,022.801 | 69.688 |
| **Total** | **4,469.901** | **4,557.043** | **87.142** |

Mean and median generation time were both **2,234.951 s (37.25 min)** for these two requests. Both came from the fund team. Subtracting all human waiting from wall time would remove earlier planning and clarification pauses that occurred before output generation.

### 3.5 Failure modes and their consequences

The Web snapshot records 29 delegations, 20 retries and 75 tool failures across 720 calls (**10.42%**). The dashboard accounted for 39 of the 75 failures (**52%**). The summaries do not identify the failed tools for that case. In the two detailed fund runs, all 13 recorded tool failures were web fetches. Separately, their task failures comprised four model timeouts, five exhausted long-output continuations and one response containing reasoning without final content. A task retry and a failed tool call are different events.

| Case | Evidence of remaining risk | Check that would resolve it |
|---|---|---|
| Booking | The status file lists three cancelled, non-required tasks covering frontend work, integration testing and QA sign-off. The recorded 7/7 reflects the remaining scope. | Demonstrate availability, overlapping requests, cancellation and rebooking against one persisted dataset. |
| Dashboard | The summary reports 57/57 server checks. Browser JavaScript defects and gaps in shared source remained. | Exercise date filters in a browser and compare totals and cancellations against known records. |
| Campus news | The editorial review listed three major and five minor revisions. | Trace claims to sources and check the revised versions across channels. |
| Detector fact-check | An article and review existed while final human acceptance was pending. | Resolve the outstanding decision and examine evidence on false positives and uncertainty. |
| Investment | The reviewer flagged annual fees of approximately HKD 1,185 versus HKD 800 in the draft and a stress model based on a different allocation. | Recalculate costs and risk using one final set of weights. Retain the calculation and corrected text. |
| Semiconductors | The final Markdown review covered research and risk work. The exported artifacts do not demonstrate the requested HTML presentation. | Verify the actual presentation source, slide navigation and evidence for the investment judgments. |

The most serious failure was a mismatch between the task graph and the original deliverable. An agent could complete every task in a reduced plan. A reviewer could even describe defects in detail while the workflow advanced to human acceptance. December changes add structured correction tasks, checks for stale test evidence and explicit replacement links. Their effect on these six cases remains untested.

### 3.6 How memory evolved

**Continuity in A.** All three Task 2 logs identify the correct Task 1 artifact through `handoff_consumed`. In software, the second output preserved `bookings.csv` as the source of active reservations and proposed `cancellations.csv` to retain deleted bookings for the dashboard. This is a concrete example of carrying design state into the next assignment. No `memory_*` events occurred in those six runs, so the handoff alone gives no evidence of long-term learning.

**Reviewed experience in B.** The two fund runs shared team ID `MidTest_20261122_S3`. The timelines count retrieval requests. The run reports separately sum the numbers of matches returned, which can include repeated matches.

| Request | Retrieval calls | Matches returned | Proposals | Approved / rejected | Learning failures |
|---|---:|---:|---:|---:|---:|
| Investment | 15 | 6 | 6 | 1 / 0 | 12 |
| Semiconductors | 9 | 4 | 2 | 0 / 0 | 7 |

At **13:01:40 UTC on 22 November**, the investment reviewer supported a lesson from the researcher’s empty response. The provider had stopped after producing reasoning tokens with no final answer. The lesson called for substantive final content before treating a response as a deliverable. The review event was followed by a recorded memory update. The researcher queried memory again at **13:01:53 UTC**. The later semiconductor run returned four matches in aggregate. The sanitized events omit individual match IDs, so we cannot identify the approved lesson among those matches or credit it with changing a later answer.

Of 19 learning failures, 12 occurred during distillation and seven during review. A failure before a proposal exists cannot be counted as a rejected proposal. The evidence shows one approved addition and substantial loss during learning. Measuring a benefit would require matching tasks, model and tool settings across repeated memory-enabled and disabled runs.

### 3.7 Conclusion and evidence

The platform reliably preserved the three observed task handoffs and recovered from documented provider failures. The strongest limit on the observed completion rate was the definition of the required work. Future evaluation should bind the final decision to the original deliverable, retain generation events for every case and record which reviewed lesson was actually retrieved.

The [evidence ledger](EVIDENCE.txt) lists run IDs, timing endpoints, counts and artifact digests. The local `Mid_Test.zip` archive has SHA-256 `e104fedbb6db46399936c69251ca2843dfa1e5845441f0a17af6e1af88cf25f2`. This identifies the local archive only. The published Web summaries do not supply a corresponding dataset digest. The [investment review](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/evaluation/completed-runs-20261122/investment-proposal/deliverables) and [semiconductor review](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/evaluation/completed-runs-20261122/semiconductor-analysis/deliverables) preserve the detailed deliverables.
