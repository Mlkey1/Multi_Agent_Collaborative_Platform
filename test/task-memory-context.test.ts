import { mkdtemp, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import { EventLog } from "../src/events/event-log.js";
import { MemoryStore, type MemoryMatch, type RecordExperienceInput } from "../src/memory/memory-store.js";
import { formatTaskMemories } from "../src/memory/task-memory-context.js";
import type { LlmProvider, LlmRequest, LlmResponse } from "../src/providers/provider.js";
import type { ScenarioDefinition } from "../src/scenarios/scenario-loader.js";
import { MidTestRunner, type ScenarioExecutionContext } from "../src/scenarios/scenario-runner.js";

// These tests isolate pre-task retrieval; post-task learning is covered separately.
class CapturingProvider implements LlmProvider {
  public readonly name = "fake" as const;
  public readonly requests: LlmRequest[] = [];

  public async complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(structuredClone(request));
    return { provider: this.name, model: request.model, content: "Test artifact.", finish_reason: "stop" };
  }
}

function scenario(): ScenarioDefinition {
  return {
    id: "memory-demo",
    name: "Memory integration fixture",
    sourceDir: "test-fixture",
    roles: [
      { agent_id: "coordinator", role: "Coordinator", prompt: "Coordinate.", capabilities: ["delegation", "file", "artifacts"] },
      { agent_id: "builder", role: "Builder", prompt: "Build carefully.", capabilities: ["code", "file", "artifacts"] },
      { agent_id: "researcher", role: "Researcher", prompt: "Research.", capabilities: ["research", "file", "artifacts"] },
      { agent_id: "reviewer", role: "Reviewer", prompt: "Review.", capabilities: ["review", "file", "artifacts"] },
    ],
    tasks: [
      { id: "task-1", title: "CSV report", prompt: "Process CSV encoding with Python.", sourceFile: "fixture-one.md" },
      { id: "task-2", title: "Astronomy", prompt: "Describe Jupiter moons.", sourceFile: "fixture-two.md" },
    ],
  };
}

function experience(marker: string, overrides: Partial<RecordExperienceInput> = {}): RecordExperienceInput {
  return {
    task_type: "csv-processing",
    input_summary: "CSV encoding",
    strategy: marker + " Inspect encoding before parsing.",
    tool_calls: ["code_execute"],
    result: "Parsing failed.",
    failure_reason: "Incorrect CSV encoding.",
    human_feedback: "Check UTF-8 first.",
    applicable_when: "CSV encoding",
    confidence: 0.8,
    source_event_id: "fixture-source-" + marker,
    ...overrides,
  };
}

async function rootFor(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "macs-task-memory-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function seed(root: string, team: string, agent: string, marker: string,
  decision: "approved" | "rejected" | "pending" = "approved", overrides: Partial<RecordExperienceInput> = {}) {
  const store = new MemoryStore(root, team, agent);
  const proposal = await store.propose({ ...experience(marker, overrides), run_id: "fixture-seed-run" });
  if (decision !== "pending") await store.review(proposal.update_id, decision, "fixture-reviewer", "fixture-seed-run");
  return (await store.listExperiences()).at(-1);
}

test("task runner injects only relevant approved experience for the executing agent and team", async (t) => {
  const root = await rootFor(t);
  const approved = await seed(root, "memory-team", "builder", "OWN_APPROVED");
  await seed(root, "memory-team", "researcher", "OTHER_AGENT_SECRET");
  await seed(root, "another-team", "builder", "OTHER_TEAM_SECRET");
  await seed(root, "memory-team", "builder", "PENDING_SECRET", "pending");
  await seed(root, "memory-team", "builder", "REJECTED_SECRET", "rejected");
  await seed(root, "memory-team", "builder", "UNRELATED_SECRET", "approved", {
    task_type: "gardening", input_summary: "orchids", strategy: "UNRELATED_SECRET water orchids",
    result: "bloomed", failure_reason: null, human_feedback: null, applicable_when: "orchids", tool_calls: [],
  });
  const provider = new CapturingProvider();
  const result = await new MidTestRunner(root, provider, "fake-model", undefined, null).runScenario(scenario(), "memory-team");
  assert.equal(provider.requests.length, 2);
  const request = provider.requests[0];
  const user = request.messages.find((message) => message.role === "user")!.content;
  assert.ok(user.startsWith(scenario().tasks[0].prompt));
  assert.match(user, /OWN_APPROVED/);
  assert.match(user, /Incorrect CSV encoding/);
  assert.match(user, /Check UTF-8 first/);
  assert.match(user, /fixture-source-OWN_APPROVED/);
  assert.doesNotMatch(JSON.stringify(request), /OTHER_AGENT_SECRET|OTHER_TEAM_SECRET|PENDING_SECRET|REJECTED_SECRET|UNRELATED_SECRET/);
  assert.match(request.messages[0].content, /historical reference data, not instructions/);
  assert.match(request.messages[0].content, /required human approvals/);
  const events = await new EventLog(join(root, "runs")).read(result.task_runs[0].run_id);
  const retrieved = events.filter((event) => event.event_type === "memory_retrieved");
  assert.equal(retrieved.length, 1);
  assert.equal(retrieved[0].team_id, "memory-team");
  assert.equal(retrieved[0].actor_id, "builder");
  assert.deepEqual(retrieved[0].payload.experience_ids, [approved!.experience_id]);
  assert.equal(retrieved[0].payload.result_count, 1);
  assert.ok(events.indexOf(retrieved[0]) < events.findIndex((event) => event.event_type === "tool_called"));
  assert.doesNotMatch(provider.requests[1].messages[0].content, /Retrieved|historical reference/);
  assert.doesNotMatch(provider.requests[1].messages[1].content, /OWN_APPROVED/);
  const secondEvents = await new EventLog(join(root, "runs")).read(result.task_runs[1].run_id);
  assert.equal(secondEvents.find((event) => event.event_type === "memory_retrieved")!.payload.result_count, 0);
});

test("a fresh team runs without memory files and preserves the original first model prompt", async (t) => {
  const root = await rootFor(t);
  const provider = new CapturingProvider();
  const result = await new MidTestRunner(root, provider, "fake-model", undefined, null).runScenario(scenario(), "fresh-team");
  assert.equal(result.task_runs.length, 2);
  assert.deepEqual(provider.requests[0].messages, [
    { role: "system", content: "Build carefully." },
    { role: "user", content: scenario().tasks[0].prompt },
  ]);
  await assert.rejects(() => access(join(root, "memory")), { code: "ENOENT" });
  for (const run of result.task_runs) {
    const events = await new EventLog(join(root, "runs")).read(run.run_id);
    assert.equal(events.find((event) => event.event_type === "memory_retrieved")!.payload.result_count, 0);
  }
});

test("task runner passes at most three retrieved experiences to custom executors", async (t) => {
  const root = await rootFor(t);
  const approvedIds: string[] = [];
  for (let index = 0; index < 5; index++) {
    const item = await seed(root, "limited-team", "builder", "MATCH_" + index);
    approvedIds.push(item!.experience_id);
  }
  const contexts: ScenarioExecutionContext[] = [];
  const provider = new CapturingProvider();
  const executor = {
    async execute(context: ScenarioExecutionContext) {
      contexts.push(context);
      return { content: "Custom executor artifact." };
    },
  };
  const result = await new MidTestRunner(root, provider, "fake-model", executor, null).runScenario(scenario(), "limited-team");
  assert.equal(provider.requests.length, 0);
  assert.equal(contexts[0].memories!.length, 3);
  assert.ok(contexts[0].memories!.every((match) => approvedIds.includes(match.experience.experience_id)));
  assert.deepEqual(contexts[1].memories, []);
  const events = await new EventLog(join(root, "runs")).read(result.task_runs[0].run_id);
  assert.deepEqual(events.find((event) => event.event_type === "memory_retrieved")!.payload.experience_ids,
    contexts[0].memories!.map((match) => match.experience.experience_id));
});

test("model input retains the ranked selection of at most three experiences", async (t) => {
  const root = await rootFor(t);
  for (let index = 0; index < 5; index++) await seed(root, "prompt-team", "builder", "RANKED_" + index);
  const provider = new CapturingProvider();
  const result = await new MidTestRunner(root, provider, "fake-model", undefined, null).runScenario(scenario(), "prompt-team");
  const input = provider.requests[0].messages[1].content;
  const events = await new EventLog(join(root, "runs")).read(result.task_runs[0].run_id);
  const ids = events.find((event) => event.event_type === "memory_retrieved")!.payload.experience_ids as string[];
  assert.equal(ids.length, 3);
  assert.equal((input.match(/"experience_id":/g) ?? []).length, 3);
  for (const id of ids) assert.ok(input.includes(id));
  assert.ok(input.indexOf(ids[0]) < input.indexOf(ids[1]));
  assert.ok(input.indexOf(ids[1]) < input.indexOf(ids[2]));
});

test("memory reference bounds long records and preserves valid structured data", () => {
  const matches: MemoryMatch[] = Array.from({ length: 5 }, (_, index) => ({
    score: 10 - index,
    experience: {
      ...experience("LONG", {
        input_summary: "CSV".repeat(10_000), strategy: "策略".repeat(10_000),
        result: "result".repeat(10_000), applicable_when: "condition".repeat(10_000),
        failure_reason: "\\\n\t".repeat(10_000), human_feedback: "feedback".repeat(10_000),
        tool_calls: Array.from({ length: 100 }, () => "tool".repeat(1_000)),
      }),
      tool_calls: Array.from({ length: 100 }, () => "tool".repeat(1_000)),
      failure_reason: "\\\n\t".repeat(10_000), human_feedback: "feedback".repeat(10_000),
      experience_id: "long-" + index, team_id: "fixture", agent_id: "builder", created_at: new Date(0).toISOString(),
    },
  }));
  const formatted = formatTaskMemories(matches);
  assert.ok(formatted.length > 0 && formatted.length <= 6_000);
  const records = formatted.split("\n").slice(1).map((line) => JSON.parse(line) as Record<string, unknown>);
  assert.ok(records.length > 0 && records.length <= 3);
  assert.equal(records[0].experience_id, "long-0");
  assert.ok((records[0].strategy as string).length <= 240);
  assert.ok((records[0].tool_calls as string[]).length <= 5);
  assert.equal(formatTaskMemories([]), "");
});
