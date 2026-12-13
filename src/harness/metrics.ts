import type { EventEnvelope } from "../domain/contracts.js";
import { effectiveRequiredTasks } from "../collaboration/required-tasks.js";

export interface TaskMetric {
  task_id: string;
  replaces_task_id?: string;
  title: string;
  required: boolean;
  state: string;
  assigned_at: string | null;
  completed_at: string | null;
  ended_at: string | null;
  execution_time_ms: number | null;
  failure_count: number;
}

export interface RunMetrics {
  run_id: string;
  team_id: string;
  started_at: string | null;
  allocation_started_at: string | null;
  accepted_at: string | null;
  ended_at: string | null;
  run_state: string;
  run_elapsed_time_ms: number | null;
  execution_time_ms: number | null;
  output_generated_at: string | null;
  acceptance_time_ms: number | null;
  task_completion_rate: number;
  required_tasks_total: number;
  required_tasks_completed: number;
  overall_success: boolean;
  human_approval_count: number;
  human_wait_time_ms: number;
  delegation_count: number;
  tool_call_count: number;
  tool_failure_count: number;
  retry_count: number;
  failure_modes: Record<string, number>;
  task_metrics: TaskMetric[];
}

interface TaskAccumulator {
  task_id: string;
  replaces_task_id?: string;
  title: string;
  required: boolean;
  state: string;
  assigned_at: string | null;
  completed_at: string | null;
  ended_at: string | null;
  failure_count: number;
  active_since: string | null;
  active_elapsed_ms: number;
  has_executed: boolean;
}

function time(value: string | null): number | null {
  return value ? Date.parse(value) : null;
}

function duration(start: string | null, end: string | null): number | null {
  const startMs = time(start);
  const endMs = time(end);
  return startMs === null || endMs === null ? null : Math.max(0, endMs - startMs);
}

/** Recompute all required metrics from the append-only event source. */
export function computeRunMetrics(events: EventEnvelope[]): RunMetrics {
  if (events.length === 0) throw new Error("cannot compute metrics without events");
  const first = events[0];
  const tasks = new Map<string, TaskAccumulator>();
  const failureModes: Record<string, number> = {};
  let startedAt: string | null = null;
  let allocationStartedAt: string | null = null;
  let acceptedAt: string | null = null;
  let outputGeneratedAt: string | null = null;
  let endedAt: string | null = null;
  let runState = 'running';
  let humanApprovalCount = 0;
  let delegationCount = 0;
  let toolCallCount = 0;
  let toolFailureCount = 0;
  let retryCount = 0;
  let humanWaitStart: string | null = null;
  let humanWaitTimeMs = 0;

  for (const event of events) {
    if (!startedAt || event.occurred_at < startedAt) startedAt = event.occurred_at;
    if (event.event_type === 'final_output_generated') outputGeneratedAt = event.occurred_at;
    if (event.event_type === "run_started") startedAt = event.occurred_at;
    if (event.event_type === "run_completed" || event.event_type === "run_output_accepted") acceptedAt = event.occurred_at;
    if (event.event_type === 'run_paused') runState = 'paused';
    if (event.event_type === 'run_resumed') { runState = 'running'; endedAt = null; acceptedAt = null; }
    if (['run_completed','run_failed','run_cancelled'].includes(event.event_type)) {
      runState = event.event_type === 'run_completed' ? 'completed' : event.event_type === 'run_failed' ? 'failed' : 'cancelled';
      endedAt = event.occurred_at;
    }
    if (event.event_type === "task_created") {
      const task = (event.payload as { task?: Record<string, unknown> }).task;
      if (task && typeof task.task_id === "string") {
        tasks.set(task.task_id, {
          task_id: task.task_id,
          ...(typeof task.replaces_task_id === "string" ? { replaces_task_id: task.replaces_task_id } : {}),
          title: typeof task.title === "string" ? task.title : task.task_id,
          required: task.required !== false,
          state: typeof task.state === "string" ? task.state : "queued",
          assigned_at: null,
          completed_at: null,
          ended_at: null,
          active_since: null,
          active_elapsed_ms: 0,
          has_executed: false,
          failure_count: 0,
        });
      }
    }
    if (event.event_type === "task_assigned") {
      const task = tasks.get(event.task_id ?? "");
      if (task) task.assigned_at ??= event.occurred_at;
      allocationStartedAt ??= event.occurred_at;
    }
    if (event.event_type === "task_state_changed") {
      const task = tasks.get(event.task_id ?? "");
      const payload = event.payload as { to?: string; reason?: string | null };
      if (task && payload.to) {
        if (task.active_since && payload.to !== 'running') {
          task.active_elapsed_ms += duration(task.active_since, event.occurred_at) ?? 0;
          task.active_since = null;
        }
        if (payload.to === 'running' && task.active_since === null) { task.active_since = event.occurred_at; task.has_executed = true; }
        if (['completed','failed','cancelled'].includes(payload.to)) task.ended_at = event.occurred_at;
        if (payload.to === 'queued') { task.ended_at = null; task.completed_at = null; }
        if (payload.to === "failed") {
          task.failure_count += 1;
          failureModes[payload.reason ?? "task_failed"] = (failureModes[payload.reason ?? "task_failed"] ?? 0) + 1;
        }
        if (payload.to === "queued" && task.state === "failed") retryCount += 1;
        task.state = payload.to;
        if (payload.to === "completed") task.completed_at = event.occurred_at;
      }
    }
    if (event.event_type === "message_sent" && (event.payload as { message?: { message_type?: string } }).message?.message_type === "delegation") delegationCount += 1;
    if (event.event_type === "approval_requested") humanApprovalCount += 1;
    if (event.event_type === "run_paused" && humanWaitStart === null) humanWaitStart = event.occurred_at;
    if (["run_resumed", "run_failed", "run_cancelled", "run_completed"].includes(event.event_type) && humanWaitStart !== null) {
      humanWaitTimeMs += duration(humanWaitStart, event.occurred_at) ?? 0;
      humanWaitStart = null;
    }
    if (event.event_type === "tool_called") toolCallCount += 1;
    if (event.event_type === "tool_result" && ["failed","denied"].includes(String((event.payload as { status?: string }).status))) {
      toolFailureCount += 1;
      const key = `tool_${String((event.payload as { tool_name?: string }).tool_name ?? "unknown")}`;
      failureModes[key] = (failureModes[key] ?? 0) + 1;
    }
  }
  const taskMetrics = [...tasks.values()].map(({active_since, active_elapsed_ms, has_executed, ...task}) => ({
    ...task,
    execution_time_ms: has_executed && active_since === null ? active_elapsed_ms : null,
  }));
  const required = effectiveRequiredTasks(taskMetrics);
  const completed = required.filter((task) => task.state === "completed").length;
  if (humanWaitStart !== null && acceptedAt !== null) humanWaitTimeMs += duration(humanWaitStart, acceptedAt) ?? 0;
  const runStartedAt = startedAt ?? first.occurred_at;
  return {
    run_id: first.run_id,
    team_id: first.team_id,
    started_at: runStartedAt,
    allocation_started_at: allocationStartedAt,
    accepted_at: acceptedAt,
    ended_at: endedAt,
    run_state: runState,
    run_elapsed_time_ms: duration(allocationStartedAt ?? runStartedAt, endedAt),
    execution_time_ms: duration(allocationStartedAt ?? runStartedAt, outputGeneratedAt ?? acceptedAt),
    output_generated_at: outputGeneratedAt,
    acceptance_time_ms: duration(allocationStartedAt ?? runStartedAt, acceptedAt),
    task_completion_rate: required.length === 0 ? 0 : Number(((completed / required.length) * 100).toFixed(2)),
    required_tasks_total: required.length,
    required_tasks_completed: completed,
    overall_success: runState === "completed",
    human_approval_count: humanApprovalCount,
    human_wait_time_ms: humanWaitTimeMs,
    delegation_count: delegationCount,
    tool_call_count: toolCallCount,
    tool_failure_count: toolFailureCount,
    retry_count: retryCount,
    failure_modes: failureModes,
    task_metrics: taskMetrics,
  };
}
