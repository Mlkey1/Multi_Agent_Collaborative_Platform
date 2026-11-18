import type { TaskRecord, TaskState } from "../domain/contracts.js";
import { TaskGraph } from "./task-graph.js";

export interface TaskExecutionResult {
  state?: Extract<TaskState, "completed" | "failed" | "needs_review" | "awaiting_human">;
  reason?: string;
}

export type TaskExecutor = (task: TaskRecord) => Promise<TaskExecutionResult | void>;

/** Dependency-aware deterministic scheduler. Model execution is injected later. */
export class TaskScheduler {
  public constructor(private readonly graph: TaskGraph) {}

  public async runReady(executor: TaskExecutor, actorId = "scheduler"): Promise<TaskRecord[]> {
    const finished: TaskRecord[] = [];
    let ready = await this.graph.ready();
    while (ready.length > 0) {
      for (const task of ready) {
        await this.graph.transition(task.task_id, "running", actorId);
        try {
          const result = (await executor(task)) ?? {};
          finished.push(await this.graph.transition(task.task_id, result.state ?? "completed", actorId, result.reason));
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          finished.push(await this.graph.transition(task.task_id, "failed", actorId, reason));
        }
      }
      ready = await this.graph.ready();
    }
    return finished;
  }
}
