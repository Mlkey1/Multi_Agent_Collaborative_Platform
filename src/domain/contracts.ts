import type { UUID } from "node:crypto";

export type Id = UUID;

export const TASK_STATES = [
  "queued",
  "blocked",
  "awaiting_human",
  "running",
  "needs_review",
  "completed",
  "failed",
  "cancelled",
] as const;
export type TaskState = (typeof TASK_STATES)[number];

export const RUN_STATES = ["running", "paused", "completed", "failed", "cancelled"] as const;
export type RunState = (typeof RUN_STATES)[number];

export const MESSAGE_TYPES = [
  "group_message",
  "direct_message",
  "delegation",
  "tool_result",
  "approval_request",
  "artifact_published",
  "run_event",
] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export type EventType =
  | "final_output_generated"
  | "evaluation_completed"
  | "run_started"
  | "run_paused"
  | "run_resumed"
  | "task_reviewed"
  | "task_created"
  | "task_assigned"
  | "task_state_changed"
  | "message_sent"
  | "tool_called"
  | "tool_result"
  | "tool_arguments_rejected"
  | "model_response_recovered"
  | "model_output_partial"
  | "model_request_started"
  | "model_request_finished"
  | "model_request_retrying"
  | "research_budget_exhausted"
  | "approval_requested"
  | "approval_resolved"
  | "approval_consumed"
  | "artifact_published"
  | "memory_retrieved"
  | "memory_update_proposed"
  | "memory_update_reviewed"
  | "memory_learning_failed"
  | "memory_model_reviewed"
  | "harness_report_generated"
  | "run_output_accepted"
  | "agent_session_created"
  | "agent_session_resumed"
  | "run_completed"
  | "run_failed"
  | "run_cancelled";

export interface EventEnvelope<TPayload = Record<string, unknown>> {
  event_id: string;
  event_type: EventType;
  occurred_at: string;
  run_id: string;
  team_id: string;
  task_id: string | null;
  actor_id: string;
  trace_id: string;
  payload: TPayload;
  schema_version: 1;
}

export interface RoleDefinition {
  agent_id: string;
  role: string;
  prompt: string;
  capabilities: string[];
  allowed_tools?: string[];
}

export interface PiSessionHandle {
  agent_id: string;
  session_id: string;
  session_file?: string;
  cwd: string;
}

export interface RunRecord {
  run_id: string;
  team_id: string;
  scenario_id: string;
  objective: string;
  state: RunState;
  created_at: string;
  updated_at: string;
  roles: RoleDefinition[];
  sessions: PiSessionHandle[];
}

export interface CreateRunInput {
  team_id: string;
  scenario_id: string;
  objective: string;
  roles: RoleDefinition[];
}

export interface MessageEnvelope {
  message_id: string;
  message_type: MessageType;
  run_id: string;
  team_id: string;
  sender_id: string;
  recipient_id: string | null;
  group_id: string | null;
  task_id: string | null;
  sent_at: string;
  content: string;
  metadata: Record<string, unknown>;
}

export interface TaskVerification { required_files: string[]; required_tools: string[]; }
export interface TaskReview { request_sha256: string; decision: 'passed' | 'changes_required' | 'unverified'; reason: string; evidence_ids: string[]; correction_task_ids: string[]; }

export interface TaskRecord {
  verification?: TaskVerification;
  replaces_task_id?: string;
  correction_of_task_id?: string;
  review?: TaskReview;
  kind?: "planning" | "execution" | "review";
  acceptance_criteria?: string;
  task_id: string;
  run_id: string;
  parent_task_id: string | null;
  title: string;
  description: string;
  required: boolean;
  owner_id: string | null;
  dependencies: string[];
  state: TaskState;
  retries: number;
  max_retries: number;
  created_at: string;
  updated_at: string;
}

export interface CreateTaskInput {
  verification?: TaskVerification;
  replaces_task_id?: string;
  correction_of_task_id?: string;
  kind?: "planning" | "execution" | "review";
  acceptance_criteria?: string;
  parent_task_id?: string | null;
  title: string;
  description: string;
  required?: boolean;
  owner_id?: string | null;
  dependencies?: string[];
  max_retries?: number;
}

export type ApprovalState = "pending" | "approved" | "rejected";

export interface ApprovalRecord {
  approval_id: string;
  run_id: string;
  task_id: string | null;
  requester_id: string;
  action: string;
  reason: string;
  context_hash: string | null;
  state: ApprovalState;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_note: string | null;
}

export interface ArtifactRecord {
  artifact_id: string;
  run_id: string;
  task_id: string | null;
  agent_id: string;
  shared_with: string[];
  filename: string;
  relative_path: string;
  bytes: number;
  sha256: string;
  created_at: string;
}
