import type { TaskRecord } from "../domain/contracts.js";

/** Only an explicit, required replacement can satisfy cancelled work. Titles and timestamps are not evidence. */
export function taskSatisfied(tasks: TaskRecord[], id: string, seen = new Set<string>()): boolean {
  if (seen.has(id)) return false;
  const task = tasks.find(t => t.task_id === id);
  if (!task) return false;
  if (task.state === 'completed') return true;
  if (task.state !== 'cancelled') return false;
  const next = new Set(seen); next.add(id);
  return tasks.some(t => t.required && t.replaces_task_id === id && taskSatisfied(tasks, t.task_id, next));
}
export function blockingRequiredTasks(tasks: TaskRecord[]): TaskRecord[] {
  return tasks.filter(t => t.required && !taskSatisfied(tasks, t.task_id));
}
