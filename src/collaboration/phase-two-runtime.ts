import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CreateTaskInput, RunRecord, TaskRecord, TaskState } from "../domain/contracts.js";
import { EventLog } from "../events/event-log.js";
import { DelegationPolicy } from "./delegation-policy.js";
import { HitlStateMachine } from "./hitl-state-machine.js";
import { MessageBus, type SendMessageInput } from "./message-bus.js";
import { TaskGraph } from "./task-graph.js";
import { TaskScheduler, type TaskExecutor } from "./scheduler.js";
import { WorkspaceManager } from "../isolation/workspace-manager.js";
import { ArtifactExchange } from "../isolation/artifact-exchange.js";
import { HostProcessSandbox } from "../isolation/host-process-sandbox.js";
import { DockerSandbox } from "../isolation/docker-sandbox.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { ToolService } from "../tools/tool-service.js";
import { GitTools } from "../tools/git-tools.js";

/** Runtime composition for phase two: collaboration is still model-independent. */
export class PhaseTwoRuntime {
  public readonly eventLog: EventLog;
  public readonly messages: MessageBus;
  public readonly tasks: TaskGraph;
  public readonly approvals: HitlStateMachine;
  public readonly scheduler: TaskScheduler;
  public readonly delegation: DelegationPolicy;

  private constructor(
    private readonly rootDir: string,
    private record: RunRecord,
  ) {
    this.eventLog = new EventLog(join(rootDir, "runs"));
    this.messages = new MessageBus(join(rootDir, "runs"), record.run_id, record.team_id, this.eventLog);
    this.tasks = new TaskGraph(join(rootDir, "runs"), record.run_id, record.team_id, this.eventLog);
    this.approvals = new HitlStateMachine(join(rootDir, "runs"), record.run_id, record.team_id, this.eventLog);
    this.scheduler = new TaskScheduler(this.tasks);
    this.delegation = new DelegationPolicy(record.roles);
  }

  public static async open(rootDir: string, runId: string): Promise<PhaseTwoRuntime> {
    if (!/^[0-9a-f-]{36}$/i.test(runId)) throw new Error("invalid run id");
    const path = join(rootDir, "runs", runId, "state.json");
    const record = JSON.parse(await readFile(path, "utf8")) as RunRecord;
    return new PhaseTwoRuntime(rootDir, record);
  }

  public async createTask(input: CreateTaskInput, actorId: string): Promise<TaskRecord> {
    return this.tasks.create(input, actorId);
  }

  public async delegate(input: CreateTaskInput & { requester_id: string; required_capabilities?: string[]; owner_id?: string }): Promise<TaskRecord> {
    this.delegation.assertCanDelegate(input.requester_id);
    const required = input.required_capabilities ?? [];
    const owner = input.owner_id
      ? (this.delegation.assertCanHandle(input.owner_id, required), input.owner_id)
      : this.delegation.chooseOwner(required, input.requester_id).agent_id;
    const task = await this.tasks.create({ ...input, owner_id: owner }, input.requester_id);
    await this.messages.send({
      message_type: "delegation",
      sender_id: input.requester_id,
      recipient_id: owner,
      task_id: task.task_id,
      content: `Delegated task: ${task.title}`,
      metadata: { required_capabilities: required },
    });
    return task;
  }

  public sendMessage(input: SendMessageInput) {
    return this.messages.send(input);
  }

  public runReady(executor: TaskExecutor, actorId = "scheduler") {
    return this.scheduler.runReady(executor, actorId);
  }

  public openTools(options: { sandbox?: "host" | "docker"; dockerImage?: string; allowHtml?: boolean } = {}): ToolService {
    const workspaces = new WorkspaceManager(this.rootDir, this.record.run_id);
    if (process.env.MACS_SANDBOX && !["docker", "host"].includes(process.env.MACS_SANDBOX)) throw new Error("MACS_SANDBOX must be docker or host");
    const sandboxMode = options.sandbox ?? (process.env.MACS_SANDBOX === "host" ? "host" : "docker");
    const sandbox = sandboxMode === "docker"
      ? new DockerSandbox(workspaces, options.dockerImage ?? process.env.MACS_DOCKER_IMAGE ?? "macs-sandbox:phase3")
      : new HostProcessSandbox(workspaces);
    return new ToolService({
      runId: this.record.run_id,
      teamId: this.record.team_id,
      registry: new ToolRegistry(this.record.roles),
      workspaces,
      artifacts: new ArtifactExchange(join(this.rootDir, "runs"), this.record.run_id, this.record.team_id, workspaces, this.eventLog, options.allowHtml ?? false),
      sandbox,
      git: new GitTools(sandbox),
      approvals: this.approvals,
      requestApproval: (input) => this.requestApproval(input),
      eventLog: this.eventLog,
    });
  }

  public async requestApproval(input: { task_id?: string | null; requester_id: string; action: string; reason: string; context_hash?: string | null }) {
    const approval = await this.approvals.request(input);
    if (approval.task_id) {
      const task = await this.tasks.get(approval.task_id);
      if (task.state === "queued" || task.state === "running") await this.tasks.transition(task.task_id, "awaiting_human", input.requester_id, "waiting for human approval");
    }
    if (this.record.state === "running") await this.setRunState("paused", "run_paused", input.requester_id, { approval_id: approval.approval_id });
    return approval;
  }

  public async resolveApproval(approvalId: string, decision: "approved" | "rejected", actorId: string, note?: string) {
    const approval = await this.approvals.resolve(approvalId, decision, actorId, note);
    if (approval.task_id) {
      const task = await this.tasks.get(approval.task_id);
      const next: TaskState = decision === "approved" ? "queued" : "cancelled";
      if (task.state === "awaiting_human") await this.tasks.transition(task.task_id, next, actorId, note ?? `human ${decision}`);
    }
    const pending = (await this.approvals.list()).some((item) => item.state === "pending");
    if (!pending && this.record.state === "paused") await this.setRunState("running", "run_resumed", actorId, { approval_id: approval.approval_id });
    return approval;
  }

  public status(): RunRecord {
    return this.record;
  }

  private async setRunState(state: RunRecord["state"], eventType: "run_paused" | "run_resumed", actorId: string, payload: Record<string, unknown>): Promise<void> {
    this.record = { ...this.record, state, updated_at: new Date().toISOString() };
    const path = join(this.rootDir, "runs", this.record.run_id, "state.json");
    await mkdir(join(this.rootDir, "runs", this.record.run_id), { recursive: true });
    await writeFile(path, `${JSON.stringify(this.record, null, 2)}\n`, "utf8");
    await this.eventLog.append({
      event_type: eventType,
      run_id: this.record.run_id,
      team_id: this.record.team_id,
      task_id: null,
      actor_id: actorId,
      trace_id: this.record.run_id,
      payload,
    });
  }
}
