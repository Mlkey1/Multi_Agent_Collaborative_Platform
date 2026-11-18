import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { strict as assert } from "node:assert";
import type { TestContext } from "node:test";
import { PhaseOneRuntime } from "../../src/runtime/phase-one-runtime.js";
import { PhaseTwoRuntime } from "../../src/collaboration/phase-two-runtime.js";
import { PinnedPiAdapter } from "../../src/pi_adapter/pi-adapter.js";
import { DISTILL_PROTOCOL, REVIEW_PROTOCOL } from "../../src/memory/task-experience-learner.js";
import { DeterministicFakeProvider } from "../../src/providers/fake-provider.js";
import type { LlmRequest, LlmResponse } from "../../src/providers/provider.js";
import type { ScenarioDefinition } from "../../src/scenarios/scenario-loader.js";

type Mode = "normal" | "rejected" | "review-error" | "invalid-draft" | "foreign-source" |
  "invalid-confidence" | "truncated-draft" | "invented-facts" | "foreign-review" | "task-error";

export class LearningProvider extends DeterministicFakeProvider {
  public readonly requests: LlmRequest[] = [];
  public constructor(public mode: Mode = "normal") { super(); }

  public override async complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(structuredClone(request));
    const system = request.messages[0].content;
    if (system.includes(REVIEW_PROTOCOL) && this.mode === "review-error") throw new Error("review service unavailable");
    if (!system.includes(DISTILL_PROTOCOL) && !system.includes(REVIEW_PROTOCOL) && this.mode === "task-error") {
      throw new Error("CSV encoding mismatch");
    }
    const response = await super.complete(request);
    if (system.includes(DISTILL_PROTOCOL)) {
      if (this.mode === "invalid-draft") return { ...response, content: "not JSON" };
      if (this.mode === "truncated-draft") return { ...response, finish_reason: "length" };
      const draft = JSON.parse(response.content) as Record<string, unknown>;
      if (this.mode === "foreign-source") draft.evidence_event_ids = ["another-run-private-event"];
      if (this.mode === "invalid-confidence") draft.confidence = 2;
      if (this.mode === "invented-facts") Object.assign(draft, {
        tool_calls: ["git_push"], result: "All business requirements passed.", failure_reason: "invented failure",
        human_feedback: "Human approved everything.", source_event_id: "forged-source", agent_id: "other", team_id: "other",
      });
      return { ...response, content: JSON.stringify(draft) };
    }
    if (system.includes(REVIEW_PROTOCOL)) {
      const review = JSON.parse(response.content) as Record<string, unknown>;
      if (this.mode === "rejected") Object.assign(review, { decision: "rejected", reason: "Lesson is not sufficiently useful." });
      if (this.mode === "foreign-review") review.evidence_event_ids = ["invented-review-source"];
      return { ...response, content: JSON.stringify(review) };
    }
    return response;
  }

  public calls(protocol: string): LlmRequest[] {
    return this.requests.filter((request) => request.messages[0].content.includes(protocol));
  }
}

function roles() {
  return [
    { agent_id: "coordinator", role: "Coordinator", prompt: "Coordinate.", capabilities: ["delegation", "file", "artifacts"] },
    { agent_id: "builder", role: "Builder", prompt: "Build using evidence.", capabilities: ["code", "file", "artifacts"] },
    { agent_id: "reviewer", role: "Reviewer", prompt: "Review another agent's lessons.", capabilities: ["review", "file", "artifacts"] },
    { agent_id: "researcher", role: "Researcher", prompt: "Research.", capabilities: ["research", "file", "artifacts"] },
  ];
}

export function scenario(): ScenarioDefinition {
  return { id: "csv-learning", name: "CSV learning", sourceDir: "fixture", roles: roles(), tasks: [
    { id: "task-1", title: "First CSV report", prompt: "Process CSV data and produce a Markdown report.", sourceFile: "one.md" },
    { id: "task-2", title: "Next CSV report", prompt: "Process another CSV file using applicable prior lessons.", sourceFile: "two.md" },
  ] };
}

export async function rootFor(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "macs-post-task-"));
  assert.equal(dirname(resolve(root)), resolve(tmpdir()));
  assert.ok(basename(root).startsWith("macs-post-task-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

export async function fixture(t: TestContext, state: "completed" | "failed" | "queued" = "completed", independentReviewer = true) {
  const root = await rootFor(t);
  const taskRoles = independentReviewer ? roles() : roles().filter((role) => role.agent_id !== "reviewer");
  if (!independentReviewer) taskRoles.find((role) => role.agent_id === "builder")!.capabilities.push("review");
  const first = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, "runs", "pi")));
  const run = await first.createRun({ team_id: "learning-team", scenario_id: "csv-learning", objective: "Process CSV", roles: taskRoles });
  t.after(() => first.close(run));
  const runtime = await PhaseTwoRuntime.open(root, run.run_id);
  const task = await runtime.delegate({ requester_id: "coordinator", owner_id: "builder", title: "CSV report", description: "Process CSV and publish a report", required_capabilities: ["file"] });
  if (state !== "queued") {
    await runtime.runReady(async () => {
      if (state === "failed") throw new Error("CSV encoding mismatch");
      const output = await runtime.openTools().call({ agentId: "builder", taskId: task.task_id, toolName: "file_write", input: { path: "output/report.md", content: "Fixture report" } });
      assert.equal(output.status, "ok");
    }, "coordinator");
    if (state === "completed") await runtime.completeRun();
    else await runtime.failRun("builder", "CSV encoding mismatch");
  }
  return { root, runtime, run, request: { agentId: "builder", taskId: task.task_id, taskType: "csv-learning" } };
}
