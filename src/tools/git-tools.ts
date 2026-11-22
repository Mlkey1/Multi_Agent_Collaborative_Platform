import type { CodeExecutionRequest, CodeExecutionResult, CodeExecutionSandbox } from "../isolation/host-process-sandbox.js";

const githubRepository = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/;

/** Commands are fixed and execute in the agent's own repository inside Docker. */
export class GitTools {
  public constructor(private readonly sandbox: CodeExecutionSandbox, private readonly env: NodeJS.ProcessEnv = process.env) {}

  public async run(agentId: string, operation: "init" | "add" | "status" | "diff" | "commit" | "push" | "staged" | "head", input: Record<string, unknown>): Promise<unknown> {
    if (operation === "push") return this.push(agentId, input);
    const args = this.argumentsFor(operation, input);
    const result = await this.git(agentId, args);
    if (result.status !== "completed") throw new Error(`Git ${operation} ${result.status}: ${result.stderr}`);
    return result;
  }

  private argumentsFor(operation: Exclude<Parameters<GitTools["run"]>[1], "push">, input: Record<string, unknown>): string[] {
    switch (operation) {
      case "init": return ["init", "--initial-branch=main", "."];
      case "add": {
        if (!Array.isArray(input.paths) || !input.paths.length || input.paths.some(p => typeof p !== "string" || p.startsWith("/") || p.startsWith("-") || p.split(/[\\/]/).includes(".."))) throw new Error("invalid staged paths");
        return ["add", "--", ...input.paths as string[]];
      }
      case "status": return ["status", "--porcelain=v1"];
      case "diff": return ["diff", "--no-ext-diff", "--no-textconv"];
      case "staged": return ["diff", "--cached", "--no-ext-diff", "--no-textconv"];
      case "head": return ["rev-parse", "HEAD"];
      case "commit": return ["commit", "-m", String(input.message)];
    }
  }

  private async push(agentId: string, input: Record<string, unknown>): Promise<CodeExecutionResult> {
    const remote = String(input.remote);
    const branch = String(input.branch);
    if (!/^[A-Za-z0-9_-]+$/.test(remote) || !/^[A-Za-z0-9._/-]+$/.test(branch) || branch.includes("..") || branch.startsWith("-")) throw new Error("invalid Git remote or branch");
    const repository = githubHttpsRepository(String(input.repository ?? ""));
    const token = githubToken(this.env);
    const current = await this.git(agentId, ["remote", "get-url", remote]);
    if (current.status !== "completed") {
      const added = await this.git(agentId, ["remote", "add", remote, repository]);
      if (added.status !== "completed") throw new Error(`Git remote add ${added.status}: ${added.stderr}`);
    } else if (current.stdout.trim() !== repository) {
      const updated = await this.git(agentId, ["remote", "set-url", remote, repository]);
      if (updated.status !== "completed") throw new Error(`Git remote set-url ${updated.status}: ${updated.stderr}`);
    }
    const pushed = await this.git(agentId, ["push", "--", remote, `HEAD:refs/heads/${branch}`], {
      network: true,
      env: githubPushEnvironment(token),
    });
    if (pushed.status !== "completed") throw new Error(`Git push ${pushed.status}: ${pushed.stderr}`);
    return pushed;
  }

  private async git(agentId: string, args: string[], options: { network?: boolean; env?: Record<string, string> } = {}): Promise<CodeExecutionResult> {
    const common = ["-c", "safe.directory=/workspace/work", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "core.pager=cat", "-c", "user.name=MACS Agent", "-c", "user.email=agent@macs.local"];
    const request: CodeExecutionRequest = {
      agentId,
      command: "git",
      args: [...common, ...args],
      cwd: "work",
      timeoutMs: 30_000,
      maxOutputBytes: 256_000,
      network: options.network,
      env: options.env,
    };
    const result = await this.sandbox.execute(request);
    const redacted = redactGitResult(result, githubTokenOrEmpty(this.env));
    if (redacted.isolation !== "docker") throw new Error("Git operations require the Docker sandbox");
    return redacted;
  }
}

export function hasGithubToken(env: NodeJS.ProcessEnv = process.env): boolean {
  return githubTokenOrEmpty(env).length > 0;
}

export function githubToken(env: NodeJS.ProcessEnv): string {
  const token = githubTokenOrEmpty(env);
  if (!token) throw new Error("GITHUB_TOKEN 未配置。请在启动服务的环境中设置后再推送。");
  return token;
}

export function githubHttpsRepository(value: string): string {
  const match = githubRepository.exec(value.trim());
  if (!match) throw new Error("repository 必须是 https://github.com/所有者/仓库.git，不能在地址中写令牌。");
  return `https://github.com/${match[1]}/${match[2]}.git`;
}

export function githubPushEnvironment(token: string): Record<string, string> {
  const header = `Authorization: Basic ${Buffer.from(`x-access-token:${token}`, "utf8").toString("base64")}`;
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
    GIT_CONFIG_VALUE_0: header,
  };
}

function githubTokenOrEmpty(env: NodeJS.ProcessEnv): string {
  const token = (env.GITHUB_TOKEN ?? env.GH_TOKEN ?? "").trim();
  if (!token || /[\r\n\0\s]/.test(token)) return "";
  return token;
}

function redactGitResult(result: CodeExecutionResult, token: string): CodeExecutionResult {
  return { ...result, stdout: redactSecret(result.stdout, token), stderr: redactSecret(result.stderr, token) };
}

function redactSecret(value: string, token: string): string {
  if (!token) return value;
  const encoded = Buffer.from(`x-access-token:${token}`, "utf8").toString("base64");
  return value.split(token).join("[redacted]").split(encoded).join("[redacted]");
}
