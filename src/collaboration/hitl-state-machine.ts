import { writeJsonSnapshot } from '../storage/atomic-json.js';
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { ApprovalRecord } from "../domain/contracts.js";
import { EventLog } from "../events/event-log.js";

export class HitlStateMachine {
  private readonly path: string;

  public constructor(
    private readonly runsRoot: string,
    private readonly runId: string,
    private readonly teamId: string,
    private readonly eventLog: EventLog,
  ) {
    this.path = join(runsRoot, runId, "approvals.json");
  }

  public async list(): Promise<ApprovalRecord[]> {
    try {
      return JSON.parse(await readFile(this.path, "utf8")) as ApprovalRecord[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  public async get(approvalId: string): Promise<ApprovalRecord | null> {
    return (await this.list()).find((approval) => approval.approval_id === approvalId) ?? null;
  }

  public async request(input: { task_id?: string | null; requester_id: string; action: string; reason: string; context_hash?: string | null }): Promise<ApprovalRecord> {
    if (!input.action.trim() || !input.reason.trim()) throw new Error("approval action and reason are required");
    const approval: ApprovalRecord = {
      approval_id: randomUUID(),
      run_id: this.runId,
      task_id: input.task_id ?? null,
      requester_id: input.requester_id,
      action: input.action,
      reason: input.reason,
      context_hash: input.context_hash ?? null,
      state: "pending",
      created_at: new Date().toISOString(),
      resolved_at: null,
      resolved_by: null,
      resolution_note: null,
    };
    await this.write([...(await this.list()), approval]);
    await this.eventLog.append({
      event_type: "approval_requested",
      run_id: this.runId,
      team_id: this.teamId,
      task_id: approval.task_id,
      actor_id: approval.requester_id,
      trace_id: approval.approval_id,
      payload: { approval },
    });
    return approval;
  }

  public async resolve(approvalId: string, decision: "approved" | "rejected", actorId: string, note?: string): Promise<ApprovalRecord> {
    if (actorId !== "human") throw new Error("only the trusted human gateway can resolve approvals");
    const approvals = await this.list();
    const index = approvals.findIndex((approval) => approval.approval_id === approvalId);
    if (index < 0) throw new Error(`approval not found: ${approvalId}`);
    if (approvals[index].state !== "pending") throw new Error(`approval is already resolved: ${approvalId}`);
    const resolved: ApprovalRecord = {
      ...approvals[index],
      state: decision,
      resolved_at: new Date().toISOString(),
      resolved_by: actorId,
      resolution_note: note ?? null,
    };
    approvals[index] = resolved;
    await this.write(approvals);
    await this.eventLog.append({
      event_type: "approval_resolved",
      run_id: this.runId,
      team_id: this.teamId,
      task_id: resolved.task_id,
      actor_id: actorId,
      trace_id: resolved.approval_id,
      payload: { approval: resolved },
    });
    return resolved;
  }

  public async consume(approvalId: string, contextHash: string, actorId: string): Promise<void> {
    if (!/^[0-9a-f-]{36}$/i.test(approvalId)) throw new Error("invalid approval id");
    const approval = await this.get(approvalId);
    if (!approval || approval.state !== "approved" || approval.resolved_by !== "human" || approval.context_hash !== contextHash || approval.requester_id !== actorId) throw new Error("approval does not authorize this operation");
    const directory = join(this.runsRoot, this.runId, "approval_uses");
    await mkdir(directory, { recursive: true });
    try {
      await writeFile(join(directory, `${approvalId}.json`), JSON.stringify({ context_hash: contextHash, used_at: new Date().toISOString() }), { encoding: "utf8", flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("approval has already been consumed");
      throw error;
    }
    await this.eventLog.append({ event_type: "approval_consumed", run_id: this.runId, team_id: this.teamId, task_id: approval.task_id, actor_id: actorId, trace_id: approvalId, payload: { approval_id: approvalId, context_hash: contextHash } });
  }

  private async write(approvals: ApprovalRecord[]): Promise<void> {
    await mkdir(join(this.runsRoot, this.runId), { recursive: true });
    await writeJsonSnapshot(this.path, approvals);
  }
}
