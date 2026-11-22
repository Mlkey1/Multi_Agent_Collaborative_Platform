import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { relative } from "node:path";
import type { CodeExecutionRequest, CodeExecutionResult, CodeExecutionSandbox } from "./host-process-sandbox.js";
import type { WorkspaceManager } from "./workspace-manager.js";
import { limitUtf8 } from "./byte-limit.js";

/** Docker-backed execution with network, capability, resource, and read-only-root controls. */
export class DockerSandbox implements CodeExecutionSandbox {
  public constructor(
    private readonly workspaces: WorkspaceManager,
    private readonly image: string,
    private readonly dockerExecutable = "docker",
  ) {
    if (!image.trim() || /[\r\n]/.test(image)) throw new Error("a Docker sandbox image is required");
  }

  public async execute(request: CodeExecutionRequest): Promise<CodeExecutionResult> {
    if (!request.command.trim()) throw new Error("code command must not be empty");
    if (!Number.isSafeInteger(request.timeoutMs) || request.timeoutMs < 1 || request.timeoutMs > 120_000) throw new Error("timeout must be between 1ms and 120000ms");
    if (!Number.isSafeInteger(request.maxOutputBytes) || request.maxOutputBytes < 1 || request.maxOutputBytes > 1_048_576) throw new Error("output limit must be between 1 and 1048576 bytes");
    const hostRoot = await this.workspaces.rootFor(request.agentId);
    const hostCwd = request.cwd === "." ? await this.workspaces.rootFor(request.agentId) : await this.workspaces.resolve(request.agentId, request.cwd ?? "work");
    const cwdRelative = relative(hostRoot, hostCwd).replaceAll("\\", "/");
    const containerCwd = cwdRelative ? `/workspace/${cwdRelative}` : "/workspace";
    const hostMount = hostRoot.replaceAll("\\", "/");
    if (hostMount.includes(",")) throw new Error("Docker mount path cannot contain a comma");
    const containerName = `macs-${randomUUID()}`;
    const args = [
      "run", "--rm", "--pull", "never", "--name", containerName, "--network", request.network ? "bridge" : "none", "--read-only",
      "--tmpfs", "/tmp:rw,noexec,nosuid,nodev",
      "--cpus", "1", "--memory", "512m", "--pids-limit", "64",
      "--cap-drop", "ALL", "--security-opt", "no-new-privileges:true",
      "--user", "1000:1000", "--mount", `type=bind,src=${hostMount},dst=/workspace`,
      "--env", "HOME=/tmp", ...sandboxEnvArgs(request.env), "--entrypoint", request.command,
      "--workdir", containerCwd, this.image, ...(request.args ?? []),
    ];
    const started = Date.now();
    return new Promise((resolve) => {
      const child = spawn(this.dockerExecutable, args, { shell: false, windowsHide: true });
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
        // Kill the container (including descendants), not just the Docker client.
        const cleanup = spawn(this.dockerExecutable, ["rm", "--force", containerName], { windowsHide: true, stdio: "ignore" });
        cleanup.on("error", () => child.kill());
        cleanup.on("close", () => child.kill());
      }, request.timeoutMs);
      child.on("error", (error) => {
        clearTimeout(timer);
        resolve({ status: "failed", exitCode: null, stdout, stderr: `${stderr}${error.message}`, durationMs: Date.now() - started, isolation: "docker" });
      });
      child.on("close", (exitCode) => {
        clearTimeout(timer);
        resolve({ status: timedOut ? "timed_out" : exitCode === 0 ? "completed" : "failed", exitCode, stdout, stderr, durationMs: Date.now() - started, isolation: "docker" });
      });
    });
  }
}

/** Allow only the Git config slots used to pass a push credential for one command. */
function sandboxEnvArgs(env: Record<string, string> | undefined): string[] {
  if (!env) return [];
  const args: string[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (!/^GIT_CONFIG_(?:COUNT|KEY_\d+|VALUE_\d+)$/.test(key) || /[\r\n\0]/.test(value)) throw new Error("sandbox environment is not allowed");
    args.push("--env", `${key}=${value}`);
  }
  return args;
}
