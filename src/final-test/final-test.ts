import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { LlmProvider } from "../providers/provider.js";
import type { RoleDefinition } from "../domain/contracts.js";
import { computeRunMetrics, type RunMetrics } from "../harness/metrics.js";
import { EventLog } from "../events/event-log.js";
import { RunHarness, type HarnessReport } from "../harness/run-harness.js";
import { MidTestRunner } from "../scenarios/scenario-runner.js";
import type { ScenarioDefinition, ScenarioTask } from "../scenarios/scenario-loader.js";

export interface FinalTestCase {
  id: string;
  name: string;
  roles: RoleDefinition[];
  tasks: Array<{ id: string; title: string; prompt: string }>;
}

export interface FinalTestSet { version: string; cases: FinalTestCase[]; }

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  return JSON.stringify(value);
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`final test ${field} must be a non-empty string`);
  return value;
}

export async function loadFinalTestSet(path: string): Promise<FinalTestSet> {
  const parsed = JSON.parse(await readFile(path, "utf8").then((value) => value.replace(/^\uFEFF/, ""))) as Record<string, unknown>;
  const version = text(parsed.version ?? "1", "version");
  if (!Array.isArray(parsed.cases) || parsed.cases.length === 0) throw new Error("final test set must contain cases");
  const ids = new Set<string>();
  const cases = parsed.cases.map((raw, index) => {
    if (!raw || typeof raw !== "object") throw new Error(`final test case ${index} must be an object`);
    const item = raw as Record<string, unknown>;
    const id = text(item.id, `case ${index} id`);
    if (ids.has(id)) throw new Error(`duplicate final test case id: ${id}`);
    ids.add(id);
    if (!Array.isArray(item.roles) || item.roles.length === 0) throw new Error(`final test case ${id} must define roles`);
    const roles = item.roles.map((role, roleIndex) => {
      if (!role || typeof role !== "object") throw new Error(`final test case ${id} role ${roleIndex} must be an object`);
      const value = role as Record<string, unknown>;
      const agentId = text(value.agent_id, `case ${id} role ${roleIndex} agent_id`);
      return { agent_id: agentId, role: text(value.role ?? agentId, `case ${id} role ${roleIndex} role`), prompt: text(value.prompt, `case ${id} role ${roleIndex} prompt`), capabilities: Array.isArray(value.capabilities) ? value.capabilities.map(String) : ["file", "artifacts"] };
    });
    if (!Array.isArray(item.tasks) || item.tasks.length < 1) throw new Error(`final test case ${id} must define at least one task`);
    const tasks = item.tasks.map((task, taskIndex) => {
      if (!task || typeof task !== "object") throw new Error(`final test case ${id} task ${taskIndex} must be an object`);
      const value = task as Record<string, unknown>;
      return { id: text(value.id, `case ${id} task ${taskIndex} id`), title: text(value.title, `case ${id} task ${taskIndex} title`), prompt: text(value.prompt, `case ${id} task ${taskIndex} prompt`) };
    });
    return { id, name: text(item.name ?? id, `case ${id} name`), roles, tasks };
  });
  return { version, cases };
}

function toScenario(testCase: FinalTestCase): ScenarioDefinition {
  if (testCase.tasks.length < 2) throw new Error(`case ${testCase.id} must define at least two tasks for continuity testing`);
  return { id: testCase.id, name: testCase.name, sourceDir: "final-test-set", roles: testCase.roles, tasks: testCase.tasks.slice(0, 2).map((task) => ({ ...task, sourceFile: "final-test-set" })) as [ScenarioTask, ScenarioTask] };
}

export async function runFinalTestSet(rootDir: string, set: FinalTestSet, provider: LlmProvider, model: string) {
  return new MidTestRunner(rootDir, provider, model).runSet(set.cases.map(toScenario));
}

export interface FrozenConfig { created_at: string; sha256: string; config: Record<string, unknown>; }

export async function freezeConfig(path: string, config: Record<string, unknown>): Promise<FrozenConfig> {
  const frozen = { created_at: new Date().toISOString(), sha256: createHash("sha256").update(canonical(config)).digest("hex"), config };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(frozen, null, 2)}\n`, "utf8");
  return frozen;
}

export async function verifyFrozenConfig(path: string, current: Record<string, unknown>): Promise<void> {
  const frozen = JSON.parse(await readFile(path, "utf8")) as FrozenConfig;
  const hash = createHash("sha256").update(canonical(current)).digest("hex");
  if (hash !== frozen.sha256) throw new Error(`configuration changed after freeze: expected ${frozen.sha256}, got ${hash}`);
}

export async function collectPerformanceBaseline(rootDir: string, runIds: string[]): Promise<{ generated_at: string; runs: Array<{ run_id: string; metrics: RunMetrics }> }> {
  const harness = new RunHarness(rootDir);
  const runs = [] as Array<{ run_id: string; metrics: RunMetrics }>;
  for (const runId of runIds) runs.push({ run_id: runId, metrics: await harness.metrics(runId) });
  const baseline = { generated_at: new Date().toISOString(), runs };
  await mkdir(join(rootDir, "final-test"), { recursive: true });
  await writeFile(join(rootDir, "final-test", "performance-baseline.json"), `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
  return baseline;
}

export async function replayRun(rootDir: string, runId: string): Promise<{ run_id: string; metrics: RunMetrics; report: HarnessReport; event_count: number }> {
  const events = await new EventLog(join(rootDir, "runs")).read(runId);
  if (events.length === 0) throw new Error(`cannot replay missing run: ${runId}`);
  const harness = new RunHarness(rootDir);
  const report = await harness.generate(runId);
  return { run_id: runId, metrics: computeRunMetrics(events), report, event_count: events.length };
}
