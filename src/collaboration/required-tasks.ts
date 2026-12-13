import type { TaskRecord } from "../domain/contracts.js";

type RequiredTaskState = Pick<TaskRecord, 'task_id' | 'required' | 'replaces_task_id'> & { state: string };

/**
 * Count effective required work, not the number of attempts. Replacement links
 * are created only against existing cancelled required tasks, and carry their
 * acceptance criteria. A pending/failed replacement is still required work.
 * Keep cancelled tasks without an explicit required replacement in the total.
 */
export function effectiveRequiredTasks<T extends RequiredTaskState>(tasks: readonly T[]): T[] {
  const required = tasks.filter(task => task.required);
  const replaced = new Set(required.map(task => task.replaces_task_id).filter((id): id is string => Boolean(id)));
  return required.filter(task => task.state !== 'cancelled' || !replaced.has(task.task_id));
}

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
