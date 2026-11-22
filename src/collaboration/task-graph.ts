import { writeJsonSnapshot } from '../storage/atomic-json.js';
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { CreateTaskInput, TaskRecord, TaskState } from "../domain/contracts.js";
import { EventLog } from "../events/event-log.js";

const transitions: Record<TaskState, readonly TaskState[]> = {
  queued: ["blocked", "awaiting_human", "running", "cancelled"],
  blocked: ["queued", "cancelled"],
  awaiting_human: ["queued", "cancelled"],
  running: ["awaiting_human", "needs_review", "completed", "failed", "cancelled"],
  needs_review: ["running", "completed", "failed", "cancelled"],
  completed: [],
  failed: ["queued", "cancelled"],
  cancelled: [],
};

/** Persisted task graph and state-transition authority for one run. */
export class TaskGraph {
  private readonly path: string;

  public constructor(
    private readonly runsRoot: string,
    private readonly runId: string,
    private readonly teamId: string,
    private readonly eventLog: EventLog,
  ) {
    this.path = join(runsRoot, runId, "tasks.json");
  }

  public async list(): Promise<TaskRecord[]> {
    try {
      return JSON.parse(await readFile(this.path, "utf8")) as TaskRecord[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  public async get(taskId: string): Promise<TaskRecord> {
    const task = (await this.list()).find((candidate) => candidate.task_id === taskId);
    if (!task) throw new Error(`task not found: ${taskId}`);
    return task;
  }

  public async create(input: CreateTaskInput, actorId: string): Promise<TaskRecord> {
    if (!input.title.trim()) throw new Error("task title must not be empty");
    const tasks = await this.list();
    for (const dependency of input.dependencies ?? []) {
      if (!tasks.some((task) => task.task_id === dependency)) throw new Error(`dependency not found: ${dependency}`);
    }
    if (input.parent_task_id && !tasks.some((task) => task.task_id === input.parent_task_id)) {
      throw new Error(`parent task not found: ${input.parent_task_id}`);
    }
    const now = new Date().toISOString();
    const task: TaskRecord = {
      task_id: randomUUID(),
      kind: input.kind,
      acceptance_criteria: input.acceptance_criteria,
      run_id: this.runId,
      parent_task_id: input.parent_task_id ?? null,
      title: input.title,
      description: input.description,
      required: input.required ?? true,
      owner_id: input.owner_id ?? null,
      dependencies: [...(input.dependencies ?? [])],
      state: "queued",
      retries: 0,
      max_retries: input.max_retries ?? 0,
      created_at: now,
      updated_at: now,
    };
    await this.write([...tasks, task]);
    await this.eventLog.append({
      event_type: "task_created",
      run_id: this.runId,
      team_id: this.teamId,
      task_id: task.task_id,
      actor_id: actorId,
      trace_id: task.task_id,
      payload: { task },
    });
    if (task.owner_id) await this.assign(task.task_id, task.owner_id, actorId);
    return task;
  }

  public async assign(taskId: string, ownerId: string, actorId: string): Promise<TaskRecord> {
    const tasks = await this.list();
    const index = tasks.findIndex((task) => task.task_id === taskId);
    if (index < 0) throw new Error(`task not found: ${taskId}`);
    tasks[index] = { ...tasks[index], owner_id: ownerId, updated_at: new Date().toISOString() };
    await this.write(tasks);
    await this.eventLog.append({
      event_type: "task_assigned",
      run_id: this.runId,
      team_id: this.teamId,
      task_id: taskId,
      actor_id: actorId,
      trace_id: taskId,
      payload: { owner_id: ownerId },
    });
    return tasks[index];
  }

  public async transition(taskId: string, nextState: TaskState, actorId: string, reason?: string): Promise<TaskRecord> {
    const tasks = await this.list();
    const index = tasks.findIndex((task) => task.task_id === taskId);
    if (index < 0) throw new Error(`task not found: ${taskId}`);
    const current = tasks[index];
    if (!transitions[current.state].includes(nextState)) {
      throw new Error(`invalid task transition ${current.state} -> ${nextState}`);
    }
    const next = { ...current, state: nextState, updated_at: new Date().toISOString() };
    tasks[index] = next;
    await this.write(tasks);
    await this.eventLog.append({
      event_type: "task_state_changed",
      run_id: this.runId,
      team_id: this.teamId,
      task_id: taskId,
      actor_id: actorId,
      trace_id: taskId,
      payload: { from: current.state, to: nextState, reason: reason ?? null },
    });
    return next;
  }

  public async ready(): Promise<TaskRecord[]> {
    const tasks = await this.list();
    return tasks.filter((task) => task.state === "queued" && task.dependencies.every((id) => tasks.find((candidate) => candidate.task_id === id)?.state === "completed"));
  }

  private async write(tasks: TaskRecord[]): Promise<void> {
    await mkdir(join(this.runsRoot, this.runId), { recursive: true });
    await writeJsonSnapshot(this.path, tasks);
  }
}
