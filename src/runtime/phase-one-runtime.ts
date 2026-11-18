import { writeJsonSnapshot } from '../storage/atomic-json.js';
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { CreateRunInput, EventType, RunRecord } from "../domain/contracts.js";
import { EventLog } from "../events/event-log.js";
import type { PiSessionAdapter } from "../pi_adapter/pi-adapter.js";
import { WorkspaceManager } from "../isolation/workspace-manager.js";

export class PhaseOneRuntime {
  private readonly eventLog: EventLog;

  public constructor(
    private readonly rootDir: string,
    private readonly pi: PiSessionAdapter,
  ) {
    this.eventLog = new EventLog(join(rootDir, "runs"));
  }

  public get rootDirectory(): string {
    return this.rootDir;
  }

  public async createRun(input: CreateRunInput): Promise<RunRecord> {
    if (!input.objective.trim()) throw new Error("objective must not be empty");
    if (input.roles.length === 0) throw new Error("at least one role is required");
    const roleIds = input.roles.map((role) => role.agent_id);
    if (new Set(roleIds).size !== roleIds.length || roleIds.some((id) => !/^[a-zA-Z0-9_-]+$/.test(id))) throw new Error("role ids must be unique safe path segments");
    const runId = randomUUID();
    const now = new Date().toISOString();
    const sessions = [];
    const workspaces = new WorkspaceManager(this.rootDir, runId);
    for (const role of input.roles) {
      const workspace = await workspaces.ensure(role.agent_id);
      const result = await this.pi.create({ runId, agentId: role.agent_id, workspace });
      sessions.push(result.handle);
    }
    const record: RunRecord = {
      run_id: runId,
      team_id: input.team_id,
      scenario_id: input.scenario_id,
      objective: input.objective,
      state: "running",
      created_at: now,
      updated_at: now,
      roles: input.roles,
      sessions,
    };
    await this.writeRecord(record);
    const traceId = randomUUID();
    await this.append(record, "run_started", "human", traceId, {
      scenario_id: input.scenario_id,
      objective: input.objective,
      role_count: input.roles.length,
    });
    for (const session of sessions) {
      await this.append(record, "agent_session_created", session.agent_id, traceId, {
        session_id: session.session_id,
        session_file: session.session_file,
      });
    }
    return record;
  }

  public async resumeRun(runId: string): Promise<RunRecord> {
    if (!/^[0-9a-f-]{36}$/i.test(runId)) throw new Error("invalid run id");
    const record = await this.readRecord(runId);
    if (record.state === "completed" || record.state === "cancelled") return record;
    const sessions = [];
    const traceId = randomUUID();
    for (const session of record.sessions) {
      const workspace = join(this.rootDir, "workspaces", runId, session.agent_id);
      const result = await this.pi.resume({
        runId,
        agentId: session.agent_id,
        workspace,
        sessionFile: session.session_file,
      });
      sessions.push(result.handle);
      await this.append(record, "agent_session_resumed", session.agent_id, traceId, {
        session_id: result.handle.session_id,
      });
    }
    const resumed: RunRecord = { ...record, state: record.state === "paused" ? "paused" : "running", updated_at: new Date().toISOString(), sessions };
    await this.writeRecord(resumed);
    if (resumed.state === "running") await this.append(resumed, "run_resumed", "human", traceId, {});
    return resumed;
  }

  public async status(runId: string): Promise<{ record: RunRecord; event_count: number }> {
    const record = await this.readRecord(runId);
    return { record, event_count: (await this.eventLog.read(runId)).length };
  }

  public async close(record: RunRecord): Promise<void> {
    await Promise.all(record.roles.map((role) => this.pi.close(role.agent_id)));
  }

  private async append(record: RunRecord, eventType: EventType, actorId: string, traceId: string, payload: Record<string, unknown>): Promise<void> {
    await this.eventLog.append({
      event_type: eventType,
      run_id: record.run_id,
      team_id: record.team_id,
      task_id: null,
      actor_id: actorId,
      trace_id: traceId,
      payload,
    });
  }

  private async writeRecord(record: RunRecord): Promise<void> {
    const path = join(this.rootDir, "runs", record.run_id, "state.json");
    await mkdir(join(this.rootDir, "runs", record.run_id), { recursive: true });
    await writeJsonSnapshot(path, record);
  }

  private async readRecord(runId: string): Promise<RunRecord> {
    if (!/^[0-9a-f-]{36}$/i.test(runId)) throw new Error("invalid run id");
    const path = join(this.rootDir, "runs", runId, "state.json");
    return JSON.parse(await readFile(path, "utf8")) as RunRecord;
  }
}
