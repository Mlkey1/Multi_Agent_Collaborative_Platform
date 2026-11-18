import { access } from "node:fs/promises";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { PhaseTwoRuntime } from "../src/collaboration/phase-two-runtime.js";
import { MemoryStore } from "../src/memory/memory-store.js";
import { DISTILL_PROTOCOL, REVIEW_PROTOCOL } from "../src/memory/task-experience-learner.js";
import { MidTestRunner } from "../src/scenarios/scenario-runner.js";
import { LearningProvider, rootFor, scenario } from "./helpers/task-experience-fixtures.js";

test("runner learns after Task 1, reviews separately, persists, and retrieves in Task 2 without seeded memory", async (t) => {
  const root = await rootFor(t);
  const provider = new LearningProvider();
  const result = await new MidTestRunner(root, provider, "fake-model").runScenario(scenario(), "learning-team");
  const proposals = await new MemoryStore(root, "learning-team", "builder").listProposals();
  const experiences = await new MemoryStore(root, "learning-team", "builder").listExperiences();
  assert.equal(proposals.length, 2);
  assert.equal(experiences.length, 2);
  assert.ok(proposals.every((proposal) => proposal.state === "approved" && proposal.reviewed_by === "reviewer"));
  assert.equal(provider.calls(DISTILL_PROTOCOL).length, 2);
  assert.equal(provider.calls(REVIEW_PROTOCOL).length, 2);
  const work = provider.requests.filter((request) => !request.messages[0].content.includes(DISTILL_PROTOCOL) && !request.messages[0].content.includes(REVIEW_PROTOCOL));
  assert.equal(work.length, 2);
  assert.doesNotMatch(work[0].messages[1].content, /Retrieved reviewed experiences/);
  assert.match(work[1].messages[1].content, /Retrieved reviewed experiences/);
  assert.ok(work[1].messages[1].content.includes(experiences[0].experience_id));
  const runtime = await PhaseTwoRuntime.open(root, result.task_runs[0].run_id);
  const events = await runtime.eventLog.read(result.task_runs[0].run_id);
  assert.ok(events.some((event) => event.event_id === experiences[0].source_event_id));
  const proposed = events.findIndex((event) => event.event_type === "memory_update_proposed");
  const reviewed = events.findIndex((event) => event.event_type === "memory_update_reviewed");
  const report = events.findIndex((event) => event.event_type === "harness_report_generated");
  assert.ok(proposed >= 0 && reviewed > proposed && report > reviewed);
  assert.deepEqual(experiences[0].tool_calls, ["file_write", "artifact_publish"]);
  assert.match(experiences[0].result, /not independently validated/);
  assert.equal(experiences[0].human_feedback, null);
  assert.equal((await new MemoryStore(root, "learning-team", "reviewer").listExperiences()).length, 0);
  assert.equal((await new MemoryStore(root, "other-team", "builder").retrieve({ task_type: "csv-learning" })).length, 0);
});

test("failed execution yields a reviewed cautionary lesson while preserving the task error and writing no empty output", async (t) => {
  const root = await rootFor(t);
  const provider = new LearningProvider("task-error");
  await assert.rejects(() => new MidTestRunner(root, provider, "fake-model").runScenario(scenario(), "failed-team"), /CSV encoding mismatch/);
  const store = new MemoryStore(root, "failed-team", "builder");
  const experiences = await store.listExperiences();
  const proposals = await store.listProposals();
  assert.equal(experiences.length, 1);
  assert.match(experiences[0].failure_reason!, /CSV encoding mismatch/);
  assert.match(experiences[0].result, /^Execution failed:/);
  assert.deepEqual(experiences[0].tool_calls, []);
  const runtime = await PhaseTwoRuntime.open(root, proposals[0].run_id);
  assert.equal(runtime.status().state, "failed");
  const events = await runtime.eventLog.read(proposals[0].run_id);
  assert.ok(events.some((event) => event.event_id === experiences[0].source_event_id && event.event_type === "run_failed"));
  assert.ok(!events.some((event) => event.event_type === "run_completed"));
  await assert.rejects(() => access(join(root, "workspaces", proposals[0].run_id, "builder", "output", "task-1.md")), { code: "ENOENT" });
});

test("distillation failure does not turn an otherwise finished scenario into a task failure", async (t) => {
  const root = await rootFor(t);
  const provider = new LearningProvider("invalid-draft");
  const result = await new MidTestRunner(root, provider, "fake-model").runScenario(scenario(), "learning-team");
  assert.equal(result.task_runs.length, 2);
  assert.equal((await new MemoryStore(root, "learning-team", "builder").listExperiences()).length, 0);
  for (const item of result.task_runs) {
    const runtime = await PhaseTwoRuntime.open(root, item.run_id);
    assert.equal(runtime.status().state, "completed");
    assert.ok((await runtime.eventLog.read(item.run_id)).some((event) => event.event_type === "memory_learning_failed"));
  }
});

test("an unexpected learning hook error is audited without replacing successful task results", async (t) => {
  const root = await rootFor(t);
  const learner = { async learn(): Promise<never> { throw new Error("unexpected learning hook error"); } };
  const result = await new MidTestRunner(root, new LearningProvider(), "fake-model", undefined, learner).runScenario(scenario(), "hook-team");
  assert.equal(result.task_runs.length, 2);
  for (const item of result.task_runs) {
    const runtime = await PhaseTwoRuntime.open(root, item.run_id);
    assert.equal(runtime.status().state, "completed");
    assert.ok((await runtime.eventLog.read(item.run_id)).some((event) => event.event_type === "memory_learning_failed" && event.payload.stage === "hook"));
  }
});

test("an unexpected learning hook error does not replace the original execution failure", async (t) => {
  const root = await rootFor(t);
  const learner = { async learn(): Promise<never> { throw new Error("unexpected learning hook error"); } };
  const executor = { async execute(): Promise<never> { throw new Error("original task execution error"); } };
  await assert.rejects(() => new MidTestRunner(root, new LearningProvider(), "fake-model", executor, learner).runScenario(scenario(), "hook-team"), /original task execution error/);
});
