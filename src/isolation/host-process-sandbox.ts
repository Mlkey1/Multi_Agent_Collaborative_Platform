import { spawn } from "node:child_process";
import type { WorkspaceManager } from "./workspace-manager.js";
import { limitUtf8 } from "./byte-limit.js";

export interface CodeExecutionRequest {
  agentId: string;
  command: string;
  args?: string[];
  cwd?: string;
  timeoutMs: number;
  maxOutputBytes: number;
  /** Only git push sets this. Other commands stay offline. */
  network?: boolean;
  /** Process environment for this command only. Never taken from the model. */
  env?: Record<string, string>;
}

export interface CodeExecutionResult {
  status: "completed" | "failed" | "timed_out";
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  isolation: "degraded-host-process" | "docker";
}

export interface CodeExecutionSandbox {
  execute(request: CodeExecutionRequest): Promise<CodeExecutionResult>;
}

/** Development fallback; it constrains cwd/time/output but cannot disable host networking. */
export class HostProcessSandbox implements CodeExecutionSandbox {
  public constructor(private readonly workspaces: WorkspaceManager) {}

  public async execute(request: CodeExecutionRequest): Promise<CodeExecutionResult> {
    if (!request.command.trim()) throw new Error("code command must not be empty");
    if (!Number.isSafeInteger(request.timeoutMs) || request.timeoutMs < 1 || request.timeoutMs > 120_000) throw new Error("timeout must be between 1ms and 120000ms");
    if (!Number.isSafeInteger(request.maxOutputBytes) || request.maxOutputBytes < 1 || request.maxOutputBytes > 1_048_576) throw new Error("output limit must be between 1 and 1048576 bytes");
    if (request.network) throw new Error("networked execution requires the Docker sandbox");
    const cwd = request.cwd === "." ? await this.workspaces.rootFor(request.agentId) : await this.workspaces.resolve(request.agentId, request.cwd ?? "work");
    const started = Date.now();
    return new Promise((resolve) => {
      const child = spawn(request.command, request.args ?? [], {
        cwd,
        shell: false,
        windowsHide: true,
        env: {
          PATH: process.env.PATH ?? "",
          SystemRoot: process.env.SystemRoot ?? "",
          TEMP: process.env.TEMP ?? "",
          TMP: process.env.TMP ?? "",
        },
      });
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      const append = (current: string, chunk: Buffer): string => {
        const remaining = request.maxOutputBytes - Buffer.byteLength(stdout + stderr);
        return current + limitUtf8(chunk.toString("utf8"), Math.max(0, remaining));
      };
      child.stdout.on("data", (chunk: Buffer) => { stdout = append(stdout, chunk); });
      child.stderr.on("data", (chunk: Buffer) => { stderr = append(stderr, chunk); });
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, request.timeoutMs);
      child.on("error", (error) => {
        clearTimeout(timer);
        resolve({ status: "failed", exitCode: null, stdout, stderr: `${stderr}${error.message}`, durationMs: Date.now() - started, isolation: "degraded-host-process" });
      });
      child.on("close", (exitCode) => {
        clearTimeout(timer);
        resolve({ status: timedOut ? "timed_out" : exitCode === 0 ? "completed" : "failed", exitCode, stdout, stderr, durationMs: Date.now() - started, isolation: "degraded-host-process" });
      });
    });
  }
}
