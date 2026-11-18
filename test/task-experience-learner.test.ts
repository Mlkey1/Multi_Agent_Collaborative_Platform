import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ModelTaskExperienceLearner, DISTILL_PROTOCOL, REVIEW_PROTOCOL } from "../src/memory/task-experience-learner.js";
import { LearningProvider, fixture } from "./helpers/task-experience-fixtures.js";

test("an explicit reviewer rejection is persisted and never becomes retrievable experience", async (t) => {
  const { runtime, request } = await fixture(t);
  const result = await new ModelTaskExperienceLearner(new LearningProvider("rejected"), "fake-model").learn(runtime, request);
  assert.equal(result.status, "rejected");
  const proposals = await runtime.memoryFor("builder").listProposals();
  assert.equal(proposals[0].reviewed_by, "reviewer");
  assert.equal(proposals[0].state, "rejected");
  assert.equal((await runtime.retrieveMemory("builder", { task_type: "csv-learning" })).length, 0);
});

test("review failures leave a non-retrievable pending proposal; retry and repeated completion do not duplicate experience", async (t) => {
  const { runtime, request } = await fixture(t);
  const provider = new LearningProvider("review-error");
  const learner = new ModelTaskExperienceLearner(provider, "fake-model");
  assert.equal((await learner.learn(runtime, request)).status, "pending");
  assert.equal((await runtime.memoryFor("builder").listProposals())[0].state, "pending");
  assert.equal((await runtime.retrieveMemory("builder", { task_type: "csv-learning" })).length, 0);
  const events = await runtime.eventLog.read(runtime.status().run_id);
  assert.ok(events.some((event) => event.event_type === "memory_learning_failed" && event.payload.stage === "review"));
  provider.mode = "normal";
  const reviewed = await learner.learn(runtime, request);
  assert.equal(reviewed.status, "approved");
  assert.deepEqual(await learner.learn(runtime, request), reviewed);
  assert.equal(provider.calls(DISTILL_PROTOCOL).length, 1);
  assert.equal(provider.calls(REVIEW_PROTOCOL).length, 2);
  assert.equal((await runtime.memoryFor("builder").listProposals()).length, 1);
  assert.equal((await runtime.memoryFor("builder").listExperiences()).length, 1);
});

for (const mode of ["invalid-draft", "foreign-source", "invalid-confidence", "truncated-draft"] as const) {
  test("invalid distillation cannot create a proposal: " + mode, async (t) => {
    const { runtime, request } = await fixture(t);
    const provider = new LearningProvider(mode);
    assert.equal((await new ModelTaskExperienceLearner(provider, "fake-model").learn(runtime, request)).status, "failed");
    assert.equal((await runtime.memoryFor("builder").listProposals()).length, 0);
    assert.equal((await runtime.memoryFor("builder").listExperiences()).length, 0);
    assert.equal(provider.calls(REVIEW_PROTOCOL).length, 0);
  });
}

test("model-supplied tool names, outcomes, identities and source ids cannot replace authoritative logged facts", async (t) => {
  const { runtime, request } = await fixture(t);
  const provider = new LearningProvider("invented-facts");
  assert.equal((await new ModelTaskExperienceLearner(provider, "fake-model").learn(runtime, request)).status, "approved");
  const experience = (await runtime.memoryFor("builder").listExperiences())[0];
  assert.equal(experience.agent_id, "builder");
  assert.equal(experience.team_id, "learning-team");
  assert.deepEqual(experience.tool_calls, ["file_write"]);
  assert.match(experience.result, /not independently validated/);
  assert.equal(experience.failure_reason, null);
  assert.equal(experience.human_feedback, null);
  assert.notEqual(experience.source_event_id, "forged-source");
  const reviewInput = JSON.parse(provider.calls(REVIEW_PROTOCOL)[0].messages[1].content) as { proposed_experience: Record<string, unknown> };
  assert.deepEqual(reviewInput.proposed_experience.tool_calls, ["file_write"]);
});

test("an approval citing foreign evidence remains pending and cannot enter long-term memory", async (t) => {
  const { runtime, request } = await fixture(t);
  assert.equal((await new ModelTaskExperienceLearner(new LearningProvider("foreign-review"), "fake-model").learn(runtime, request)).status, "pending");
  assert.equal((await runtime.memoryFor("builder").listProposals())[0].state, "pending");
  assert.equal((await runtime.memoryFor("builder").listExperiences()).length, 0);
});

test("a role cannot review its own lesson when no independent reviewer exists", async (t) => {
  const { runtime, request } = await fixture(t, "completed", false);
  const provider = new LearningProvider();
  assert.equal((await new ModelTaskExperienceLearner(provider, "fake-model").learn(runtime, request)).status, "pending");
  assert.equal(provider.calls(REVIEW_PROTOCOL).length, 0);
  assert.equal((await runtime.memoryFor("builder").listExperiences()).length, 0);
});

test("evidence sent to reflection excludes other agents, teams, tasks and conversation text", async (t) => {
  const { runtime, request, run } = await fixture(t);
  for (const [team, agent, taskId, marker] of [
    [run.team_id, "researcher", request.taskId, "OTHER_AGENT_SECRET"],
    ["another-team", "builder", request.taskId, "OTHER_TEAM_SECRET"],
    [run.team_id, "builder", "another-task", "OTHER_TASK_SECRET"],
  ]) {
    await runtime.eventLog.append({ event_type: "tool_called", run_id: run.run_id, team_id: team, actor_id: agent,
      task_id: taskId, trace_id: "fixture", payload: { tool_name: marker } });
  }
  await runtime.sendMessage({ message_type: "direct_message", sender_id: "researcher", recipient_id: "coordinator", content: "PRIVATE_CONVERSATION_SECRET" });
  const provider = new LearningProvider();
  assert.equal((await new ModelTaskExperienceLearner(provider, "fake-model").learn(runtime, request)).status, "approved");
  assert.doesNotMatch(JSON.stringify(provider.requests), /OTHER_AGENT_SECRET|OTHER_TEAM_SECRET|OTHER_TASK_SECRET|PRIVATE_CONVERSATION_SECRET/);
  assert.deepEqual((await runtime.memoryFor("builder").listExperiences())[0].tool_calls, ["file_write"]);
  assert.equal((await new ModelTaskExperienceLearner(provider, "fake-model").learn(runtime, { ...request, agentId: "researcher" })).status, "failed");
  assert.equal((await runtime.memoryFor("researcher").listProposals()).length, 0);
});

test("a non-terminal task does not trigger learning or a model request", async (t) => {
  const { runtime, request } = await fixture(t, "queued");
  const provider = new LearningProvider();
  assert.equal((await new ModelTaskExperienceLearner(provider, "fake-model").learn(runtime, request)).status, "skipped");
  assert.equal(provider.requests.length, 0);
  assert.equal((await runtime.memoryFor("builder").listProposals()).length, 0);
});
