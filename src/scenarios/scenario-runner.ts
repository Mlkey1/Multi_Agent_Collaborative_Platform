import { createHash } from "node:crypto";
import { join } from "node:path";
import type { LlmProvider } from "../providers/provider.js";
import type { MemoryMatch } from "../memory/memory-store.js";
import { ModelTaskExperienceLearner, type TaskExperienceLearner } from "../memory/task-experience-learner.js";
import { formatTaskMemories, MEMORY_REFERENCE_INSTRUCTION, TASK_MEMORY_LIMIT } from "../memory/task-memory-context.js";
import { PinnedPiAdapter } from "../pi_adapter/pi-adapter.js";
import { PhaseOneRuntime } from "../runtime/phase-one-runtime.js";
import { PhaseTwoRuntime } from "../collaboration/phase-two-runtime.js";
import type { RoleDefinition, RunRecord } from "../domain/contracts.js";
import { ContinuityStore, type ContinuityEntry } from "./continuity-store.js";
import type { ScenarioDefinition, ScenarioTask } from "./scenario-loader.js";

export interface ScenarioExecutionContext {
  scenario: ScenarioDefinition;
  task: ScenarioTask;
  role: RoleDefinition;
  run: RunRecord;
  prior: ContinuityEntry[];
  /** Reviewed experiences scoped to the current team and executing agent. */
  memories?: MemoryMatch[];
}

export interface ScenarioExecutionResult { content: string; filename?: string; }
export interface ScenarioModelExecutor { execute(context: ScenarioExecutionContext): Promise<ScenarioExecutionResult>; }

export class ProviderScenarioExecutor implements ScenarioModelExecutor {
  public constructor(private readonly provider: LlmProvider, private readonly model: string) {}
  public async execute(context: ScenarioExecutionContext): Promise<ScenarioExecutionResult> {
    const prior = context.prior.map((item) => `Previous ${item.task_id}: ${item.content}`).join("\n\n");
    const memoryReference = formatTaskMemories(context.memories ?? []);
    const userContent = [context.task.prompt, prior, memoryReference].filter(Boolean).join("\n\n").trim();
    const response = await this.provider.complete({
      model: this.model,
      max_tokens: 512,
      messages: [
        { role: "system", content: memoryReference ? context.role.prompt + "\n\n" + MEMORY_REFERENCE_INSTRUCTION : context.role.prompt },
        { role: "user", content: userContent },
      ],
    });
    return { content: response.content, filename: /html\s+slide/i.test(context.task.title) ? "semiconductor-analysis.html" : `${context.task.id}.md` };
  }
}

export interface ScenarioRunResult {
  scenario_id: string;
  team_id: string;
  task_runs: Array<{ task_id: string; run_id: string; report_path: string; artifact_filename: string }>;
}

export class MidTestRunner {
  public constructor(private readonly rootDir: string, private readonly provider: LlmProvider, private readonly model: string, private readonly executor: ScenarioModelExecutor = new ProviderScenarioExecutor(provider, model), private readonly learner: TaskExperienceLearner | null = new ModelTaskExperienceLearner(provider, model)) {}

  public async runScenario(scenario: ScenarioDefinition, teamId = `mid-test-${scenario.id}`): Promise<ScenarioRunResult> {
    const continuity = new ContinuityStore(this.rootDir, teamId);
    const runtime = new PhaseOneRuntime(this.rootDir, new PinnedPiAdapter(join(this.rootDir, "runs", "pi")));
    const taskRuns: ScenarioRunResult["task_runs"] = [];
    let previousRun: RunRecord | null = null;
    for (const task of scenario.tasks) {
      const run = await runtime.createRun({ team_id: teamId, scenario_id: `${scenario.id}/${task.id}`, objective: task.prompt, roles: scenario.roles });
      const collaboration = await PhaseTwoRuntime.open(this.rootDir, run.run_id);
      const coordinator = scenario.roles.find((role) => role.capabilities.includes("delegation"))?.agent_id ?? scenario.roles[0].agent_id;
      const owner = scenario.roles.find((role) => role.agent_id !== coordinator && role.capabilities.includes("file"))?.agent_id ?? scenario.roles[0].agent_id;
      const graphTask = await collaboration.delegate({ requester_id: coordinator, owner_id: owner, title: task.title, description: task.prompt, required_capabilities: ["file"], max_retries: 1 });
      await collaboration.sendMessage({ message_type: "group_message", sender_id: coordinator, group_id: teamId, task_id: graphTask.task_id, content: task.prompt, metadata: { scenario_id: scenario.id, task_id: task.id } });
      try {
        const prior = await continuity.list();
        let output: ScenarioExecutionResult = { content: "" };
        await collaboration.runReady(async (readyTask) => {
          const role = scenario.roles.find((role) => role.agent_id === readyTask.owner_id) ?? scenario.roles[0];
          const memories = await collaboration.retrieveMemory(role.agent_id, {
            task_type: scenario.id,
            text: [readyTask.title, readyTask.description].join("\n"),
            limit: TASK_MEMORY_LIMIT,
          });
          output = await this.executor.execute({ scenario, task, role, run, prior, memories });
          await collaboration.sendMessage({ message_type: "direct_message", sender_id: readyTask.owner_id ?? coordinator, recipient_id: coordinator, task_id: readyTask.task_id, content: output.content, metadata: { model: this.model } });
          return {};
        }, coordinator);
        const executed = await collaboration.tasks.get(graphTask.task_id);
        if (executed.state !== "completed") {
          const events = await collaboration.eventLog.read(run.run_id);
          const failure = [...events].reverse().find((event) => event.task_id === graphTask.task_id && event.event_type === "task_state_changed" && event.payload.to === "failed");
          throw new Error(typeof failure?.payload.reason === "string" ? failure.payload.reason : "Scenario subtask did not complete: " + executed.state);
        }
        const filename = output.filename ?? `${task.id}.md`;
        const extension = filename.toLowerCase().endsWith(".html") ? "html" : "md";
        const artifactContent = extension === "html"
          ? `<article class="slide"><pre>${output.content.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</pre></article>`
          : output.content;
        const tools = collaboration.openTools({ allowHtml: extension === "html" });
        const write = await tools.call({ agentId: owner, toolName: "file_write", input: { path: `output/${filename}`, content: artifactContent }, taskId: graphTask.task_id });
        if (write.status !== "ok") throw new Error(`scenario artifact write failed: ${write.error ?? write.status}`);
        const published = await tools.call({ agentId: owner, toolName: "artifact_publish", input: { path: `output/${filename}`, shared_with: [coordinator] }, taskId: graphTask.task_id });
        if (published.status !== "ok") throw new Error(`scenario artifact publish failed: ${published.error ?? published.status}`);
        await collaboration.completeRun("scenario-runner", `accepted ${task.id} output`);
        const artifactHash = createHash("sha256").update(output.content).digest("hex");
        await continuity.add({ scenario_id: scenario.id, task_id: task.id, title: task.title, prompt: task.prompt, content: output.content, artifact_filename: filename, artifact_sha256: artifactHash, run_id: run.run_id, created_at: new Date().toISOString() });
        taskRuns.push({ task_id: task.id, run_id: run.run_id, report_path: join(this.rootDir, "runs", run.run_id, "report.md"), artifact_filename: filename });
        previousRun = run;
      } catch (error) {
        await collaboration.failRun(owner, error instanceof Error ? error.message : String(error));
        throw error;
      } finally {
        try {
          await this.learner?.learn(collaboration, { agentId: owner, taskId: graphTask.task_id, taskType: scenario.id });
        } catch (error) {
          await collaboration.eventLog.append({
            event_type: "memory_learning_failed", run_id: run.run_id, team_id: run.team_id,
            task_id: graphTask.task_id, actor_id: owner, trace_id: graphTask.task_id,
            payload: { stage: "hook", reason: (error instanceof Error ? error.message : String(error)).slice(0, 800) },
          });
        } finally {
          await runtime.close(run);
        }
      }
      await collaboration.generateReport();
    }
    if (!previousRun) throw new Error(`scenario has no tasks: ${scenario.id}`);
    return { scenario_id: scenario.id, team_id: teamId, task_runs: taskRuns };
  }

  public async runSet(scenarios: ScenarioDefinition[]): Promise<ScenarioRunResult[]> {
    const results: ScenarioRunResult[] = [];
    for (const scenario of scenarios) results.push(await this.runScenario(scenario));
    return results;
  }
}
