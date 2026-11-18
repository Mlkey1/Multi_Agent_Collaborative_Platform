import type { CodeExecutionSandbox } from "../isolation/host-process-sandbox.js";

/** Commands are fixed and execute in the agent's own repository inside Docker. */
export class GitTools {
  public constructor(private readonly sandbox: CodeExecutionSandbox) {}

  public async run(agentId: string, operation: "init" | "add" | "status" | "diff" | "commit" | "push" | "staged" | "head", input: Record<string, unknown>): Promise<unknown> {
    const common = ["-c", "safe.directory=/workspace/work", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "core.pager=cat", "-c", "user.name=MACS Agent", "-c", "user.email=agent@macs.local"];
    let args: string[];
    switch (operation) {
      case "init": args = ["init", "--initial-branch=main", "."]; break;
      case "add": {
        if (!Array.isArray(input.paths) || !input.paths.length || input.paths.some(p => typeof p !== 'string' || p.startsWith('/') || p.startsWith('-') || p.split(/[\\/]/).includes('..'))) throw new Error('invalid staged paths');
        args = ["add", "--", ...input.paths as string[]]; break;
      }
      case "status": args = ["status", "--porcelain=v1"]; break;
      case "diff": args = ["diff", "--no-ext-diff", "--no-textconv"]; break;
      case "staged": args = ["diff", "--cached", "--no-ext-diff", "--no-textconv"]; break;
      case "head": args = ["rev-parse", "HEAD"]; break;
      case "commit": args = ["commit", "-m", String(input.message)]; break;
      case "push":
        // Default Docker network policy remains none. No credentials are injected.
        if (!/^[a-zA-Z0-9_-]+$/.test(String(input.remote)) || !/^[a-zA-Z0-9_/-]+$/.test(String(input.branch))) throw new Error("invalid Git remote or branch");
        args = ["push", "--", String(input.remote), String(input.branch)]; break;
    }
    const result = await this.sandbox.execute({ agentId, command: "git", args: [...common, ...args], cwd: "work", timeoutMs: 30000, maxOutputBytes: 256000 });
    if (result.isolation !== "docker") throw new Error("Git operations require the Docker sandbox");
    if (result.status !== "completed") throw new Error(`Git ${operation} ${result.status}: ${result.stderr}`);
    return result;
  }
}
