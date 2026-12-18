# 3. Test results and performance report

**MAIE5221 / ARIN5202 (L1) · Evolutionary Multi-Agent Collaboration System · 18 December 2026**

## 3.1 Findings and study design

The Mid-Test exposed a gap between completing the planned work and satisfying the original request. In the six selected Web runs, the team completed **39 of 39 required stages** and received human acceptance for **5 of 6 outputs**. The archive contains no independent quality verdict for any of the six requests. The semiconductor team illustrates the gap particularly well. It completed research, risk analysis and review, yet the archived deliverables contain no browser-ready slide deck.

The Mid-Test covers three four-role teams. Each receives a second request after its first assignment. The software team extends a booking system, the newsroom moves from campus reporting to fact-checking, and the fund team moves from a simulated portfolio to industry analysis. We examined two sets of records separately.

| Evidence | Selection and purpose | Limits |
|---|---|---|
| A · 17 November | Three completed same-team pairs from the local Mid-Test archive. Provider events identify HKGAI-V3. These runs measure artifact generation, retry behavior and continuity. | The earlier runner assigned one required task per request. Its automated checks do not establish human or independent acceptance. |
| B · 22–23 November | The latest exported Web run per task category, including a paused run. These records describe multi-stage delegation, waiting, review and learning. | This is a selected snapshot. The export omits the full model configuration, host, image digest and exact execution revision. The two detailed financial records have the same IDs as entries in the six-run snapshot. They count once. |

The two workflows differ in scope and human involvement. Pooling them would double-count the six objectives. Comparing their durations as a speedup would also confound the model, tool use, waiting and review. The December source snapshot describes the later design. These November observations cannot establish its performance.

## 3.2 Metric definitions

- **Required-task completion rate** equals completed required tasks divided by all required tasks in the recorded graph, multiplied by 100. The aggregate uses summed counts. A stage such as planning counts when the graph marks it required.
- **Request completion** records the number of top-level workflows that reached completion. **Human acceptance** requires an actual recorded human decision. A pending request remains in the denominator.
- **Verified goal completion** requires independent evidence for the original objective and required criteria. We give the counts of passed, failed and unverified outcomes separately. Missing verdicts cannot be counted as passes or interpreted as observed failures.
- **Execution time** starts at the first assignment and ends at generation of the final output. It includes retries and any intervening waits. For A, the final owner message is the earliest recorded full output and serves as a proxy. For B, the explicit generation event is available in two detailed exports. We also report time through acceptance and recorded human wait. Missing endpoints are excluded from the corresponding time summary.

## 3.3 A · Live HKGAI Mid-Test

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

## 3.4 B · Multi-agent Web runs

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

## 3.5 Failure modes and their consequences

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

## 3.6 How memory evolved

**Continuity in A.** All three Task 2 logs identify the correct Task 1 artifact through `handoff_consumed`. In software, the second output preserved `bookings.csv` as the source of active reservations and proposed `cancellations.csv` to retain deleted bookings for the dashboard. This is a concrete example of carrying design state into the next assignment. No `memory_*` events occurred in those six runs, so the handoff alone gives no evidence of long-term learning.

**Reviewed experience in B.** The two fund runs shared team ID `MidTest_20261122_S3`. The timelines count retrieval requests. The run reports separately sum the numbers of matches returned, which can include repeated matches.

| Request | Retrieval calls | Matches returned | Proposals | Approved / rejected | Learning failures |
|---|---:|---:|---:|---:|---:|
| Investment | 15 | 6 | 6 | 1 / 0 | 12 |
| Semiconductors | 9 | 4 | 2 | 0 / 0 | 7 |

At **13:01:40 UTC on 22 November**, the investment reviewer supported a lesson from the researcher’s empty response. The provider had stopped after producing reasoning tokens with no final answer. The lesson called for substantive final content before treating a response as a deliverable. The review event was followed by a recorded memory update. The researcher queried memory again at **13:01:53 UTC**. The later semiconductor run returned four matches in aggregate. The sanitized events omit individual match IDs, so we cannot identify the approved lesson among those matches or credit it with changing a later answer.

Of 19 learning failures, 12 occurred during distillation and seven during review. A failure before a proposal exists cannot be counted as a rejected proposal. The evidence shows one approved addition and substantial loss during learning. Measuring a benefit would require matching tasks, model and tool settings across repeated memory-enabled and disabled runs.

## 3.7 Conclusion and evidence

The platform reliably preserved the three observed task handoffs and recovered from documented provider failures. The strongest limit on the observed completion rate was the definition of the required work. Future evaluation should bind the final decision to the original deliverable, retain generation events for every case and record which reviewed lesson was actually retrieved.

The [evidence ledger](EVIDENCE.txt) lists run IDs, timing endpoints, counts and artifact digests. The local `Mid_Test.zip` archive has SHA-256 `e104fedbb6db46399936c69251ca2843dfa1e5845441f0a17af6e1af88cf25f2`. This identifies the local archive only. The published Web summaries do not supply a corresponding dataset digest. The [investment review](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/evaluation/completed-runs-20261122/investment-proposal/deliverables) and [semiconductor review](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07/evaluation/completed-runs-20261122/semiconductor-analysis/deliverables) preserve the detailed deliverables.
