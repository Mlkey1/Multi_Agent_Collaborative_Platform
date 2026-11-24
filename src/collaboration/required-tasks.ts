import type { TaskRecord } from "../domain/contracts.js";

/** Open or failed required work still blocks acceptance. A cancelled required task blocks only when no later required task has completed. */
export function blockingRequiredTasks(tasks: TaskRecord[]): TaskRecord[] {
  return tasks.filter(task => {
    if (!task.required || task.state === "completed") return false;
    if (task.state !== "cancelled") return true;
    return !tasks.some(other => other.task_id !== task.task_id && other.required && other.state === "completed" && other.created_at > task.created_at);
  });
}
