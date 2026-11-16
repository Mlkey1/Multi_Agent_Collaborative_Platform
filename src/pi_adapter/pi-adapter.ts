import { createAgentSession, SessionManager, type AgentSession } from "@earendil-works/pi-coding-agent";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { PiSessionHandle } from "../domain/contracts.js";

export interface PiSessionRequest {
  runId: string;
  agentId: string;
  workspace: string;
  sessionFile?: string;
}

export interface PiSessionAdapter {
  create(request: PiSessionRequest): Promise<{ handle: PiSessionHandle; session: AgentSession }>;
  resume(request: PiSessionRequest): Promise<{ handle: PiSessionHandle; session: AgentSession }>;
  close(agentId: string): Promise<void>;
}

/**
 * The only module that imports the pinned Pi package. Business modules use the
 * PiSessionAdapter interface and therefore do not depend on Pi class names.
 */
export class PinnedPiAdapter implements PiSessionAdapter {
  private readonly sessions = new Map<string, AgentSession>();

  public constructor(private readonly piRoot: string) {}

  public async create(request: PiSessionRequest): Promise<{ handle: PiSessionHandle; session: AgentSession }> {
    await mkdir(request.workspace, { recursive: true });
    const agentDir = join(this.piRoot, request.runId, request.agentId);
    const result = await createAgentSession({
      cwd: request.workspace,
      agentDir,
      noTools: "all",
    });
    this.sessions.set(request.agentId, result.session);
    return {
      handle: {
        agent_id: request.agentId,
        session_id: result.session.sessionId,
        session_file: result.session.getSessionStats().sessionFile,
        cwd: request.workspace,
      },
      session: result.session,
    };
  }

  public async resume(request: PiSessionRequest): Promise<{ handle: PiSessionHandle; session: AgentSession }> {
    if (!request.sessionFile) throw new Error(`Cannot resume ${request.agentId}: session_file is missing`);
    await mkdir(request.workspace, { recursive: true });
    const agentDir = join(this.piRoot, request.runId, request.agentId);
    const sessionManager = SessionManager.open(request.sessionFile, join(agentDir, "sessions"), request.workspace);
    const result = await createAgentSession({
      cwd: request.workspace,
      agentDir,
      noTools: "all",
      sessionManager,
    });
    this.sessions.set(request.agentId, result.session);
    return {
      handle: {
        agent_id: request.agentId,
        session_id: result.session.sessionId,
        session_file: result.session.getSessionStats().sessionFile,
        cwd: request.workspace,
      },
      session: result.session,
    };
  }

  public async close(agentId: string): Promise<void> {
    const session = this.sessions.get(agentId);
    if (session) {
      session.dispose();
      this.sessions.delete(agentId);
    }
  }
}
