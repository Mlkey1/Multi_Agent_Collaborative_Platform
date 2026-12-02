import { writeJsonSnapshot } from '../storage/atomic-json.js';
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { CreateTaskInput, TaskRecord, TaskState, TaskReview } from "../domain/contracts.js";
import { taskSatisfied } from './required-tasks.js';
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

export function readyTasks(tasks: TaskRecord[]): TaskRecord[] {
  return tasks.filter(task => task.state === 'queued' && task.dependencies.every(id => taskSatisfied(tasks, id)));
}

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
    let verification = input.verification;
    let acceptance = input.acceptance_criteria;
    let description = input.description;
    if (input.replaces_task_id) {
      const original = tasks.find(t => t.task_id === input.replaces_task_id);
      if (!original || original.state !== 'cancelled' || !original.required || input.required === false) throw new Error('Replacement must explicitly target cancelled required work');
      acceptance = original.acceptance_criteria;
      description = original.description + '\nReplacement instructions: ' + input.description;
      verification = {
        required_files: [...new Set([...(original.verification?.required_files ?? []), ...(verification?.required_files ?? [])])],
        required_tools: [...new Set([...(original.verification?.required_tools ?? []), ...(verification?.required_tools ?? [])])],
      };
    }
    if (input.correction_of_task_id && !tasks.some(t => t.task_id === input.correction_of_task_id)) throw new Error('Correction target not found');
    const now = new Date().toISOString();
    const task: TaskRecord = {
      task_id: randomUUID(),
      kind: input.kind,
      acceptance_criteria: acceptance,
      verification,
      replaces_task_id: input.replaces_task_id,
      correction_of_task_id: input.correction_of_task_id,
      run_id: this.runId,
      parent_task_id: input.parent_task_id ?? null,
      title: input.title,
      description,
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
    const next = { ...current, state: nextState, updated_at: new Date().toISOString(), ...(current.state === 'failed' && nextState === 'queued' ? {review: undefined} : {}) };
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
    return readyTasks(await this.list());
  }

  public async recordReview(taskId: string, review: TaskReview, actorId: string): Promise<void> {
    const tasks = await this.list();
    const task = tasks.find(t => t.task_id === taskId);
    if (!task || task.kind !== 'review' || task.state !== 'running' || task.owner_id !== actorId) throw new Error('Only the running review owner may record a verdict');
    if (task.review) throw new Error('Review already recorded');
    task.review = review;
    await this.write(tasks);
    await this.eventLog.append({event_type:'task_reviewed',run_id:this.runId,team_id:this.teamId,task_id:taskId,actor_id:actorId,trace_id:taskId,payload:{...review}});
  }

  private async write(tasks: TaskRecord[]): Promise<void> {
    await mkdir(join(this.runsRoot, this.runId), { recursive: true });
    await writeJsonSnapshot(this.path, tasks);
  }
}
