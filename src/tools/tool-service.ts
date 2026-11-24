import { createHash, randomUUID } from "node:crypto";
import { extname } from "node:path";
import type { ApprovalRecord } from "../domain/contracts.js";
import type { EventLog } from "../events/event-log.js";
import { HitlStateMachine } from "../collaboration/hitl-state-machine.js";
import { ArtifactExchange } from "../isolation/artifact-exchange.js";
import type { CodeExecutionSandbox } from "../isolation/host-process-sandbox.js";
import { WorkspaceManager } from "../isolation/workspace-manager.js";
import { ToolRegistry, type ToolName } from "./tool-registry.js";
import { GitTools } from "./git-tools.js";
import { validateInput } from "./schemas.js";
import { limitUtf8 } from "../isolation/byte-limit.js";
import { webFetch } from "./web-fetch.js";
import { webSearch } from "./web-search.js";

const WORKSPACE_TOP = new Set(["work", "output", "input", "temp"]);

/** Code paths share the container directory. `app.py` and `pkg/app.py` are stored under work/; an existing work/ prefix is kept once. */
export function sourcePath(path: string): string {
  const normalized = path.trim().replace(/\\/g, "/").replace(/^\.\/+/, "");
  const top = normalized.split("/")[0];
  return WORKSPACE_TOP.has(top) ? normalized : `work/${normalized}`;
}

/** A source file stored under work/ can be read by the same relative name the model passed to code_write. */
async function readSourceOrDocument(workspaces: WorkspaceManager, agentId: string, path: string): Promise<string> {
  try {
    return await workspaces.read(agentId, path);
  } catch (error) {
    const top = path.trim().replace(/\\/g, "/").replace(/^\.\/+/, "").split("/")[0];
    if (WORKSPACE_TOP.has(top) || !(error instanceof Error) || !/ENOENT/.test(error.message)) throw error;
    return workspaces.read(agentId, sourcePath(path));
  }
}

export interface ToolCallRequest {
  agentId: string;
  toolName: ToolName;
  input: Record<string, unknown>;
  approvalId?: string;
  taskId?: string | null;
  auditTraceId?: string;
}

export interface ToolCallResult {
  status: "ok" | "denied" | "approval_required" | "failed";
  output?: unknown;
  error?: string;
  approvalId?: string;
}

interface ToolServiceOptions {
  runId: string;
  teamId: string;
  registry: ToolRegistry;
  workspaces: WorkspaceManager;
  artifacts: ArtifactExchange;
  sandbox: CodeExecutionSandbox;
  git: GitTools;
  approvals: HitlStateMachine;
  requestApproval: (input: { task_id?: string | null; requester_id: string; action: string; reason: string; context_hash?: string | null }) => Promise<ApprovalRecord>;
  eventLog: EventLog;
  allowHtml?: boolean;
}

export class ToolService {
  public constructor(private readonly options: ToolServiceOptions) {}

  public async call(request: ToolCallRequest): Promise<ToolCallResult> {
    request = { ...request, auditTraceId: randomUUID() };
    let definition;
    try {
      definition = this.options.registry.authorize(request.agentId, request.toolName);
    } catch (error) {
      const result: ToolCallResult = { status: "denied", error: error instanceof Error ? error.message : String(error) };
      await this.auditCall(request, false);
      await this.auditResult(request, result);
      return result;
    }
    await this.auditCall(request, definition.requiresApproval);
    try {
      validateInput(definition.inputSchema, request.input);
    } catch (error) {
      const result: ToolCallResult = { status: "failed", error: error instanceof Error ? error.message : String(error) };
      await this.auditResult(request, result);
      return result;
    }
    if (definition.requiresApproval) {
      let contextHash: string;
      try {
        contextHash = await this.contextHash(request);
      } catch (error) {
        const result: ToolCallResult = { status: "failed", error: error instanceof Error ? error.message : String(error) };
        await this.auditResult(request, result);
        return result;
      }
      const approval = request.approvalId ? await this.options.approvals.get(request.approvalId) : null;
      if (!approval || approval.state !== "approved" || approval.requester_id !== request.agentId || approval.action !== request.toolName || approval.context_hash !== contextHash) {
        const created = await this.options.requestApproval({ task_id: request.taskId ?? null, requester_id: request.agentId, action: request.toolName, reason: `Tool ${request.toolName} requires human approval.`, context_hash: contextHash });
        const result: ToolCallResult = { status: "approval_required", approvalId: created.approval_id, error: "human approval required" };
        await this.auditResult(request, result);
        return result;
      }
      try {
        await this.options.approvals.consume(request.approvalId!, contextHash, request.agentId);
      } catch (error) {
        const result: ToolCallResult = { status: "denied", error: error instanceof Error ? error.message : String(error) };
        await this.auditResult(request, result);
        return result;
      }
    }
    try {
      const output = await this.dispatch(request);
      const execution = output as { status?: string } | null;
      const executionFailed = ["code_execute", "code_test"].includes(request.toolName) && execution?.status !== "completed";
      const result: ToolCallResult = { status: executionFailed ? "failed" : "ok", output: this.limitOutput(output, definition.outputLimitBytes), ...(executionFailed ? { error: `code execution ${execution?.status}` } : {}) };
      await this.auditResult(request, result);
      return result;
    } catch (error) {
      const result: ToolCallResult = { status: "failed", error: error instanceof Error ? error.message : String(error) };
      await this.auditResult(request, result);
      return result;
    }
  }

  private async auditCall(request: ToolCallRequest, requiresApproval: boolean): Promise<void> {
    await this.options.eventLog.append({
      event_type: "tool_called",
      run_id: this.options.runId,
      team_id: this.options.teamId,
      task_id: request.taskId ?? null,
      actor_id: request.agentId,
      trace_id: request.auditTraceId!,
      payload: { tool_name: request.toolName, input_keys: Object.keys(request.input), requires_approval: requiresApproval },
    });
  }

  private async dispatch(request: ToolCallRequest): Promise<unknown> {
    const input = request.input;
    switch (request.toolName) {
      case "web_search": return webSearch(this.string(input, "query"));
      case "web_fetch": return webFetch(this.string(input, "url"));
      case "file_append":
      case "code_append": {
        const path=request.toolName==='code_append'?sourcePath(this.string(input,"path")):this.string(input,"path");
        const extensions=request.toolName==='file_append'?['.md','.txt']:['.js','.mjs','.cjs','.ts','.tsx','.jsx','.py','.json','.yml','.yaml','.css','.html','.sql','.sh','.toml'];
        if(!extensions.includes(extname(path).toLowerCase()))throw new Error('Unsupported append file type');
        const appended=await this.options.workspaces.append(request.agentId,path,this.string(input,'content'),Number(input.expected_bytes));
        return {...appended,path};
      }
      case "file_read": return readSourceOrDocument(this.options.workspaces, request.agentId, this.string(input, "path"));
      case "file_write":
      case "file_update": {
        const path = this.string(input, "path");
        const allowed = [".md", ".txt"];
        if (!allowed.includes(extname(path).toLowerCase())) throw new Error("document tools allow only .md/.txt; use code_write for source files");
        if (request.toolName === "file_update") await this.options.workspaces.metadata(request.agentId, path);
        return {path:await this.options.workspaces.write(request.agentId,path,input.content as string),bytes:Buffer.byteLength(input.content as string,'utf8')};
      }
      case "file_delete": await this.options.workspaces.remove(request.agentId, this.string(input, "path")); return { deleted: true };
      case "artifact_publish": return this.options.artifacts.publish(request.agentId, this.string(input, "path"), request.taskId ?? null, Array.isArray(input.shared_with) ? input.shared_with.map(String) : []);
      case "artifact_read": {
        const result = await this.options.artifacts.read(this.string(input, "artifact_id"), request.agentId);
        return { artifact: result.artifact, content: result.content.toString("utf8") };
      }
      case "code_execute":
      case "code_test": {
        const command=this.string(input,"command");
        if(/\s/.test(command))throw new Error('command 只能填写可执行程序名；请把参数放入 args 数组。例如 command="python3", args=["--version"]。整条 shell 脚本可使用 command="sh", args=["-c", "脚本内容"]，仍在隔离容器内执行。');
        return this.options.sandbox.execute({
        agentId: request.agentId,
        command: this.string(input, "command"),
        args: Array.isArray(input.args) ? input.args.map(String) : [],
        cwd: typeof input.cwd === "string" ? input.cwd : "work",
        timeoutMs: typeof input.timeout_ms === "number" ? input.timeout_ms : 120_000,
        maxOutputBytes: typeof input.max_output_bytes === "number" ? input.max_output_bytes : 1_048_576,
      });
      }
      case "code_write": {
        const path = sourcePath(this.string(input, "path"));
        if (![".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".py", ".json", ".yml", ".yaml", ".css", ".html", ".sql", ".sh", ".toml"].includes(extname(path).toLowerCase())) throw new Error("unsupported source file type");
        await this.options.workspaces.write(request.agentId, path, input.content as string);
        return { path, bytes: Buffer.byteLength(input.content as string, "utf8") };
      }
      case "git_init": return this.options.git.run(request.agentId, "init", input);
      case "git_add": return this.options.git.run(request.agentId, "add", input);
      case "git_status": return this.options.git.run(request.agentId, "status", input);
      case "git_diff": return this.options.git.run(request.agentId, "diff", input);
      case "git_commit": return this.options.git.run(request.agentId, "commit", input);
      case "git_push": return this.options.git.run(request.agentId, "push", input);
      case "human_ask": return this.options.requestApproval({ task_id: request.taskId ?? null, requester_id: request.agentId, action: "human_reply", reason: this.string(input, "question") });
      case "human_approve": return this.options.approvals.get(this.string(input, "approval_id"));
      default: throw new Error(`tool ${request.toolName} is registered but its phase-three executor is not enabled`);
    }
  }

  private string(input: Record<string, unknown>, key: string): string {
    if (typeof input[key] !== "string" || !input[key].trim()) throw new Error(`${key} must be a non-empty string`);
    return input[key] as string;
  }

  private async contextHash(request: ToolCallRequest): Promise<string> {
    let version: unknown = null;
    if (request.toolName === "file_delete") {
      try { version = await this.options.workspaces.read(request.agentId, this.string(request.input, "path")); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") version = "missing"; else throw error; }
    }
    if (request.toolName === "git_commit") version = (await this.options.git.run(request.agentId, "staged", {}) as { stdout: string }).stdout;
    if (request.toolName === "git_push") version = (await this.options.git.run(request.agentId, "head", {}) as { stdout: string }).stdout;
    const versionHash = createHash("sha256").update(JSON.stringify(version)).digest("hex");
    const sortedInput = Object.fromEntries(Object.entries(request.input).sort(([a], [b]) => a.localeCompare(b)));
    return createHash("sha256").update(JSON.stringify({ actor: request.agentId, task: request.taskId ?? null, tool_name: request.toolName, input: sortedInput, version: versionHash })).digest("hex");
  }

  private limitOutput(output: unknown, maxBytes: number): unknown {
    if (typeof output === "string") return limitUtf8(output, maxBytes);
    if (output && typeof output === "object" && "content" in output && typeof (output as { content: unknown }).content === "string") {
      const content = (output as { content: string }).content;
      return { ...output as Record<string, unknown>, content: limitUtf8(content, maxBytes) };
    }
    return output;
  }

  private async auditResult(request: ToolCallRequest, result: ToolCallResult): Promise<void> {
    await this.options.eventLog.append({
      event_type: "tool_result",
      run_id: this.options.runId,
      team_id: this.options.teamId,
      task_id: request.taskId ?? null,
      actor_id: request.agentId,
      trace_id: request.auditTraceId!,
      payload: { tool_name: request.toolName, status: result.status, error: result.error ?? null },
    });
  }
}
