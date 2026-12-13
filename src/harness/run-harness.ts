import type { EvaluationResult } from './evaluate-run.js';
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EventEnvelope } from "../domain/contracts.js";
import { EventLog } from "../events/event-log.js";
import { computeRunMetrics, type RunMetrics } from "./metrics.js";

export interface ConversationIndexEntry {
  message_id: string;
  occurred_at: string;
  sender_id: string;
  recipient_id: string | null;
  group_id: string | null;
  task_id: string | null;
  content: string;
}

export interface ArtifactIndexEntry {
  artifact_id: string;
  occurred_at: string;
  task_id: string | null;
  agent_id: string;
  filename: string;
  relative_path: string;
  sha256: string;
}

export interface HarnessReport {
  run_id: string;
  generated_at: string;
  metrics: RunMetrics;
  conversation: ConversationIndexEntry[];
  artifacts: ArtifactIndexEntry[];
  event_count: number;
  evaluation?: EvaluationResult;
  memory: {retrieved: number; approved_updates: number; rejected_updates: number};
  failure_events: Array<{ event_type: string; occurred_at: string; task_id: string | null; actor_id: string; reason: string | null }>;
}

/**
 * Run-level evidence and metrics writer. It reads the event log every time,
 * so a report can be deleted and reproduced without trusting cached counters.
 */
export class RunHarness {
  private readonly eventLog: EventLog;

  public constructor(private readonly rootDir: string) {
    this.eventLog = new EventLog(join(rootDir, "runs"));
  }

  public async events(runId: string): Promise<EventEnvelope[]> {
    return this.eventLog.read(runId);
  }

  public async metrics(runId: string): Promise<RunMetrics> {
    return computeRunMetrics(await this.events(runId));
  }

  public async generate(runId: string): Promise<HarnessReport> {
    const existingEvents = await this.events(runId);
    if (existingEvents.length === 0) throw new Error(`run has no events: ${runId}`);
    await this.eventLog.append({
      event_type: "harness_report_generated",
      run_id: runId,
      team_id: existingEvents[0].team_id,
      task_id: null,
      actor_id: "harness",
      trace_id: runId,
      payload: { source: "events.jsonl" },
    });
    const events = await this.events(runId);
    const metrics = computeRunMetrics(events);
    const conversation: ConversationIndexEntry[] = [];
    const artifacts: ArtifactIndexEntry[] = [];
    const failureEvents: HarnessReport["failure_events"] = [];
    for (const event of events) {
      if (event.event_type === "message_sent") {
        const message = (event.payload as { message?: ConversationIndexEntry }).message;
        if (message) conversation.push({
          message_id: message.message_id,
          occurred_at: event.occurred_at,
          sender_id: message.sender_id,
          recipient_id: message.recipient_id,
          group_id: message.group_id,
          task_id: message.task_id,
          content: message.content,
        });
      }
      if (event.event_type === "artifact_published") {
        const artifact = (event.payload as { artifact?: ArtifactIndexEntry }).artifact;
        if (artifact) artifacts.push({
          artifact_id: artifact.artifact_id,
          occurred_at: event.occurred_at,
          task_id: artifact.task_id,
          agent_id: artifact.agent_id,
          filename: artifact.filename,
          relative_path: artifact.relative_path,
          sha256: artifact.sha256,
        });
      }
      if (["run_failed", "tool_result", "task_state_changed"].includes(event.event_type)) {
        const payload = event.payload as { status?: string; to?: string; reason?: string | null; error?: string | null };
        if (event.event_type === "run_failed" || payload.status && ["failed","denied"].includes(payload.status) || payload.to === "failed") {
          failureEvents.push({ event_type: event.event_type, occurred_at: event.occurred_at, task_id: event.task_id, actor_id: event.actor_id, reason: payload.reason ?? payload.error ?? payload.status ?? null });
        }
      }
    }
    const report: HarnessReport = {
      run_id: runId,
      generated_at: new Date().toISOString(),
      metrics,
      conversation,
      artifacts,
      event_count: events.length,
      evaluation:JSON.parse(await readFile(join(this.rootDir,'runs',runId,'evaluation.json'),'utf8').catch(()=>'null'))??undefined,
      memory:{retrieved:events.filter(e=>e.event_type==='memory_retrieved').reduce((n,e)=>n+Number(e.payload.result_count??0),0),approved_updates:events.filter(e=>e.event_type==='memory_update_reviewed'&&e.payload.decision==='approved').length,rejected_updates:events.filter(e=>e.event_type==='memory_update_reviewed'&&e.payload.decision==='rejected').length},
      failure_events: failureEvents,
    };
    const runDir = join(this.rootDir, "runs", runId);
    await mkdir(runDir, { recursive: true });
    await writeFile(join(runDir, "metrics.json"), `${JSON.stringify(metrics, null, 2)}\n`, "utf8");
    await writeFile(join(runDir, "conversation-index.json"), `${JSON.stringify(conversation, null, 2)}\n`, "utf8");
    await writeFile(join(runDir, "artifacts-index.json"), `${JSON.stringify(artifacts, null, 2)}\n`, "utf8");
    await writeFile(join(runDir, "report.md"), this.toMarkdown(report), "utf8");
    return report;
  }

  private toMarkdown(report: HarnessReport): string {
    const metrics = report.metrics;
    const failureLines = report.failure_events.length === 0
      ? "- None recorded."
      : report.failure_events.map((failure) => `- ${failure.occurred_at}: ${failure.event_type} (${failure.reason ?? "no reason"})`).join("\n");
    return [
      `# Run report: ${report.run_id}`,
      "",
      `Generated: ${report.generated_at}`,
      `Team: ${metrics.team_id}`,
      "",
      "## Metrics",
      "",
      `- Run state: ${metrics.run_state}`,
      `- Overall success: ${metrics.overall_success ? "yes" : "no"}`,
      `- Workflow task completion: ${metrics.task_completion_rate}% (${metrics.required_tasks_completed}/${metrics.required_tasks_total})`,
      `- Execution time: ${metrics.execution_time_ms === null ? (metrics.ended_at ? "not accepted (run ended)" : "pending") : `${metrics.execution_time_ms} ms`}`,
      `- Acceptance time: ${metrics.acceptance_time_ms ?? "pending"} ms`,
      `- Independent quality: ${report.evaluation?.status ?? "unverified"}`,
      `- Quality task completion: ${report.evaluation ? report.evaluation.task_quality_completion_rate.toFixed(2)+"%" : "unverified"}`,
      `- Memory retrieved / approved / rejected: ${report.memory.retrieved} / ${report.memory.approved_updates} / ${report.memory.rejected_updates}`,
      `- Run elapsed time: ${metrics.run_elapsed_time_ms === null ? "pending" : `${metrics.run_elapsed_time_ms} ms`}`,
      `- Human approvals: ${metrics.human_approval_count}`,
      `- Human wait time: ${metrics.human_wait_time_ms} ms`,
      `- Delegations: ${metrics.delegation_count}`,
      `- Tool calls/failures: ${metrics.tool_call_count}/${metrics.tool_failure_count}`,
      `- Retries: ${metrics.retry_count}`,
      "",
      "## Task metrics",
      "",
      "Completion counts effective required tasks: explicit replacements supersede cancelled predecessors. The table below retains every attempt.",
      "",
      "| Task | Required | State | Execution (ms) | Failures |",
      "|---|---:|---|---:|---:|",
      ...metrics.task_metrics.map((task) => `| ${task.title.replace(/\|/g, "\\|")} | ${task.required ? "yes" : "no"} | ${task.state} | ${task.execution_time_ms ?? "pending"} | ${task.failure_count} |`),
      "",
      "## Failure modes",
      "",
      failureLines,
      "",
      "## Evidence index",
      "",
      `- Events: ${report.event_count}`,
      `- Conversation messages: ${report.conversation.length}`,
      `- Published artifacts: ${report.artifacts.length}`,
      "- Source of truth: `events.jsonl`; metrics are recomputable with the Harness.",
      "",
    ].join("\n");
  }
}
