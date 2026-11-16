import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { PinnedPiAdapter } from "../src/pi_adapter/pi-adapter.js";
import { PhaseOneRuntime } from "../src/runtime/phase-one-runtime.js";
import { PhaseTwoRuntime } from "../src/collaboration/phase-two-runtime.js";
import { computeRunMetrics } from "../src/harness/metrics.js";

const roles = [
  { agent_id: "coordinator", role: "Coordinator", prompt: "Coordinate.", capabilities: ["planning", "delegation"] },
  { agent_id: "builder", role: "Builder", prompt: "Build.", capabilities: ["code", "file"] },
  { agent_id: "reviewer", role: "Reviewer", prompt: "Review.", capabilities: ["review", "qa"] },
];

test("phase four keeps pending memory out of retrieval and reuses approved team memory", async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-phase4-"));
  const runtime = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, "pi")));
  const taskOneRun = await runtime.createRun({ team_id: "continuity-team", scenario_id: "task-1", objective: "build a first artifact", roles });
  const taskOne = await PhaseTwoRuntime.open(root, taskOneRun.run_id);
  const rejected = await taskOne.proposeMemoryUpdate("builder", {
    task_type: "artifact",
    input_summary: "unreviewed attempt",
    strategy: "unsafe shortcut",
    result: "unknown",
    applicable_when: "never",
    confidence: 0.1,
    source_event_id: "test-rejected",
  });
  await taskOne.reviewMemoryUpdate("builder", rejected.update_id, "rejected", "reviewer", "insufficient evidence");
  assert.equal((await taskOne.memoryFor("builder").listExperiences()).length, 0);
  const approved = await taskOne.proposeMemoryUpdate("builder", {
    task_type: "artifact",
    input_summary: "create a Markdown artifact",
    strategy: "write, publish, then review",
    tool_calls: ["file_write", "artifact_publish"],
    result: "artifact passed review",
    applicable_when: "text artifact with a reviewer",
    confidence: 0.9,
    source_event_id: "test-approved",
  });
  await taskOne.reviewMemoryUpdate("builder", approved.update_id, "approved", "reviewer", "verified in Task 1");
  assert.equal((await taskOne.memoryFor("builder").listExperiences()).length, 1);
  await runtime.close(taskOneRun);

  const taskTwoRun = await runtime.createRun({ team_id: "continuity-team", scenario_id: "task-2", objective: "reuse the artifact strategy", roles });
  const taskTwo = await PhaseTwoRuntime.open(root, taskTwoRun.run_id);
  const matches = await taskTwo.retrieveMemory("builder", { task_type: "artifact", text: "Markdown reviewer", limit: 3 });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].experience.strategy, "write, publish, then review");
  const events = await taskTwo.eventLog.read(taskTwoRun.run_id);
  assert.ok(events.some((event) => event.event_type === "memory_retrieved"));
  await runtime.close(taskTwoRun);
});

test("phase five writes a recomputable report with completion and failure evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-phase5-"));
  const runtime = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, "pi")));
  const record = await runtime.createRun({ team_id: "harness-team", scenario_id: "scenario-1", objective: "run a measured task", roles });
  const collaboration = await PhaseTwoRuntime.open(root, record.run_id);
  const task = await collaboration.delegate({ requester_id: "coordinator", title: "Measured build", description: "Build and report", required_capabilities: ["code"] });
  await collaboration.runReady(async (readyTask) => {
    await collaboration.sendMessage({ message_type: "direct_message", sender_id: readyTask.owner_id ?? "builder", recipient_id: "coordinator", task_id: readyTask.task_id, content: "artifact ready" });
  });
  await collaboration.completeRun("human", "accepted test output");
  const report = await collaboration.generateReport();
  assert.equal(report.metrics.overall_success, true);
  assert.equal(report.metrics.task_completion_rate, 100);
  assert.equal(report.metrics.required_tasks_completed, 1);
  assert.ok(report.metrics.execution_time_ms !== null);
  assert.equal(report.conversation.length, 2);
  assert.ok(report.event_count >= 8);
  const recomputed = computeRunMetrics(await collaboration.harness.events(record.run_id));
  assert.deepEqual(recomputed.task_completion_rate, report.metrics.task_completion_rate);
  assert.deepEqual(recomputed.required_tasks_completed, report.metrics.required_tasks_completed);
  await rm(join(root, "runs", record.run_id, "report.md"));
  const regenerated = await collaboration.generateReport();
  assert.equal(regenerated.metrics.task_completion_rate, report.metrics.task_completion_rate);
  await runtime.close(record);
});
