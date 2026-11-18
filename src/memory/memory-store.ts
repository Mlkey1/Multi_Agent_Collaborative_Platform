import { writeTextSnapshot } from '../storage/atomic-json.js';
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { EventLog } from "../events/event-log.js";

export type MemoryUpdateState = "pending" | "approved" | "rejected";

export interface MemoryExperience {
  experience_id: string;
  team_id: string;
  agent_id: string;
  task_type: string;
  input_summary: string;
  strategy: string;
  tool_calls: string[];
  result: string;
  failure_reason: string | null;
  human_feedback: string | null;
  applicable_when: string;
  confidence: number;
  source_event_id: string;
  created_at: string;
}

export interface MemoryUpdateProposal {
  update_id: string;
  team_id: string;
  agent_id: string;
  run_id: string;
  experience: Omit<MemoryExperience, "experience_id" | "team_id" | "agent_id" | "created_at">;
  state: MemoryUpdateState;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  review_note: string | null;
}

export interface MemoryQuery {
  task_type?: string;
  text?: string;
  tools?: string[];
  limit?: number;
}

export interface MemoryMatch {
  experience: MemoryExperience;
  score: number;
}

export interface RecordExperienceInput {
  task_type: string;
  input_summary: string;
  strategy: string;
  tool_calls?: string[];
  result: string;
  failure_reason?: string | null;
  human_feedback?: string | null;
  applicable_when: string;
  confidence: number;
  source_event_id: string;
}

export interface ProposeMemoryUpdateInput extends RecordExperienceInput {
  run_id: string;
}

function tokens(value: string): Set<string> {
  return new Set(value.toLowerCase().split(/[^a-z0-9_\u4e00-\u9fff]+/u).filter((token) => token.length > 1));
}

/**
 * File-backed, auditable memory for one team. The store deliberately exposes
 * only reviewed experiences through retrieve(); pending proposals cannot
 * silently change future agent behaviour.
 */
export class MemoryStore {
  private readonly directory: string;
  private readonly experiencesPath: string;
  private readonly proposalsPath: string;

  public constructor(
    private readonly rootDir: string,
    private readonly teamId: string,
    private readonly agentId: string,
    private readonly eventLog?: EventLog,
  ) {
    if (!/^[a-zA-Z0-9_-]+$/.test(teamId)) throw new Error("team id must be a safe path segment");
    if (!/^[a-zA-Z0-9_-]+$/.test(agentId)) throw new Error("agent id must be a safe path segment");
    this.directory = join(rootDir, "memory", teamId, agentId);
    this.experiencesPath = join(this.directory, "experiences.jsonl");
    this.proposalsPath = join(this.directory, "pending_updates.jsonl");
  }

  public async listExperiences(): Promise<MemoryExperience[]> {
    return this.readJsonl<MemoryExperience>(this.experiencesPath);
  }

  public async listProposals(): Promise<MemoryUpdateProposal[]> {
    return this.readJsonl<MemoryUpdateProposal>(this.proposalsPath);
  }

  public async propose(input: ProposeMemoryUpdateInput): Promise<MemoryUpdateProposal> {
    this.validate(input);
    const now = new Date().toISOString();
    const proposal: MemoryUpdateProposal = {
      update_id: randomUUID(),
      team_id: this.teamId,
      agent_id: this.agentId,
      run_id: input.run_id,
      experience: {
        task_type: input.task_type,
        input_summary: input.input_summary,
        strategy: input.strategy,
        tool_calls: [...(input.tool_calls ?? [])],
        result: input.result,
        failure_reason: input.failure_reason ?? null,
        human_feedback: input.human_feedback ?? null,
        applicable_when: input.applicable_when,
        confidence: input.confidence,
        source_event_id: input.source_event_id,
      },
      state: "pending",
      created_at: now,
      reviewed_at: null,
      reviewed_by: null,
      review_note: null,
    };
    await this.append(this.proposalsPath, proposal);
    await this.emit(input.run_id, "memory_update_proposed", input.source_event_id, {
      update_id: proposal.update_id,
      agent_id: this.agentId,
      task_type: proposal.experience.task_type,
    });
    return proposal;
  }

  public async review(
    updateId: string,
    decision: "approved" | "rejected",
    reviewerId: string,
    runId: string,
    note?: string,
  ): Promise<MemoryUpdateProposal> {
    const proposals = await this.listProposals();
    const index = proposals.findIndex((proposal) => proposal.update_id === updateId);
    if (index < 0) throw new Error(`memory update not found: ${updateId}`);
    const current = proposals[index];
    if (current.state !== "pending") throw new Error(`memory update has already been reviewed: ${updateId}`);
    const reviewed: MemoryUpdateProposal = {
      ...current,
      state: decision,
      reviewed_at: new Date().toISOString(),
      reviewed_by: reviewerId,
      review_note: note ?? null,
    };
    proposals[index] = reviewed;
    await this.writeJsonl(this.proposalsPath, proposals);
    if (decision === "approved") {
      const experience: MemoryExperience = {
        experience_id: randomUUID(),
        team_id: this.teamId,
        agent_id: this.agentId,
        created_at: reviewed.reviewed_at!,
        ...reviewed.experience,
      };
      await this.append(this.experiencesPath, experience);
    }
    await this.emit(runId, "memory_update_reviewed", updateId, {
      update_id: updateId,
      decision,
      reviewer_id: reviewerId,
    });
    return reviewed;
  }

  public async retrieve(query: MemoryQuery, runId?: string, actorId = this.agentId): Promise<MemoryMatch[]> {
    const experiences = await this.listExperiences();
    const requestedTools = new Set((query.tools ?? []).map((tool) => tool.toLowerCase()));
    const queryTokens = tokens([query.task_type ?? "", query.text ?? "", ...(query.tools ?? [])].join(" "));
    const matches = experiences.map((experience) => {
      const experienceTokens = tokens([
        experience.task_type,
        experience.input_summary,
        experience.strategy,
        experience.result,
        experience.applicable_when,
        ...experience.tool_calls,
      ].join(" "));
      const overlap = [...queryTokens].filter((token) => experienceTokens.has(token)).length;
      const taskBonus = query.task_type && experience.task_type.toLowerCase() === query.task_type.toLowerCase() ? 2 : 0;
      const toolBonus = [...requestedTools].filter((tool) => experience.tool_calls.map((item) => item.toLowerCase()).includes(tool)).length;
      return { experience, score: overlap + taskBonus + toolBonus };
    })
      .filter((match) => match.score > 0 || (queryTokens.size === 0 && match.experience.confidence > 0))
      .sort((left, right) => right.score - left.score || right.experience.created_at.localeCompare(left.experience.created_at))
      .slice(0, Math.max(1, Math.min(query.limit ?? 5, 50)));
    if (runId && this.eventLog) {
      await this.emit(runId, "memory_retrieved", runId, {
        agent_id: actorId,
        result_count: matches.length,
        experience_ids: matches.map((match) => match.experience.experience_id),
      });
    }
    return matches;
  }

  private validate(input: RecordExperienceInput): void {
    for (const [key, value] of Object.entries(input)) {
      if (["failure_reason", "human_feedback"].includes(key) && (value === null || value === undefined)) continue;
      if (key === "confidence") continue;
      if (key === "tool_calls") continue;
      if (typeof value !== "string" || !value.trim()) throw new Error(`memory ${key} must not be empty`);
    }
    if (!Number.isFinite(input.confidence) || input.confidence < 0 || input.confidence > 1) throw new Error("memory confidence must be between 0 and 1");
    if (input.tool_calls && input.tool_calls.some((tool) => !tool.trim())) throw new Error("memory tool calls must not contain empty names");
  }

  private async emit(runId: string, eventType: "memory_update_proposed" | "memory_update_reviewed" | "memory_retrieved", traceId: string, payload: Record<string, unknown>): Promise<void> {
    if (!this.eventLog) return;
    await this.eventLog.append({
      event_type: eventType,
      run_id: runId,
      team_id: this.teamId,
      task_id: null,
      actor_id: this.agentId,
      trace_id: traceId,
      payload,
    });
  }

  private async append(path: string, value: unknown): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    await appendFile(path, `${JSON.stringify(value)}\n`, "utf8");
  }

  private async readJsonl<T>(path: string): Promise<T[]> {
    try {
      const contents = await readFile(path, "utf8");
      return contents.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as T);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  private async writeJsonl(path: string, values: unknown[]): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const contents = values.length === 0 ? "" : `${values.map((value) => JSON.stringify(value)).join("\n")}\n`;
    await writeTextSnapshot(path, contents);
  }
}

/** Team-level facade that keeps the run context out of agent memory files. */
export class MemoryManager {
  private readonly stores = new Map<string, MemoryStore>();

  public constructor(
    private readonly rootDir: string,
    private readonly teamId: string,
    private readonly eventLog?: EventLog,
  ) {}

  public forAgent(agentId: string): MemoryStore {
    const existing = this.stores.get(agentId);
    if (existing) return existing;
    const store = new MemoryStore(this.rootDir, this.teamId, agentId, this.eventLog);
    this.stores.set(agentId, store);
    return store;
  }
}
