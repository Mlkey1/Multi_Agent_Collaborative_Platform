import { lstat, mkdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";

const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

/** Owns per-agent paths and rejects absolute paths and traversal before I/O. */
export class WorkspaceManager {
  private readonly workspaceRoot: string;

  public constructor(private readonly rootDir: string, private readonly runId: string) {
    this.assertAgentId(runId);
    this.workspaceRoot = resolve(rootDir, "workspaces", runId);
  }

  public async ensure(agentId: string): Promise<string> {
    this.assertAgentId(agentId);
    const root = join(this.workspaceRoot, agentId);
    await this.rejectLinks(root);
    await Promise.all(["input", "work", "output", "temp"].map((name) => mkdir(join(root, name), { recursive: true })));
    return root;
  }

  public async resolve(agentId: string, relativePath: string): Promise<string> {
    const root = await this.ensure(agentId);
    if (!relativePath || /[\x00-\x1f:*?"<>|]/.test(relativePath) || isAbsolute(relativePath) || relativePath.startsWith("\\") || relativePath.startsWith("/")) {
      throw new Error("workspace path must be a non-empty relative path");
    }
    const parts = relativePath.split(/[\\/]/);
    if (parts.some((part) => part === ".." || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw new Error("workspace path escapes or uses a reserved path");
    const candidate = resolve(root, normalize(relativePath));
    const outside = relative(root, candidate);
    if (outside === "" || outside === ".." || outside.startsWith(`..${sep}`) || isAbsolute(outside)) {
      throw new Error("workspace path escapes the agent workspace");
    }
    await this.rejectLinks(candidate);
    await this.assertRealPathInside(root, candidate);
    return candidate;
  }

  public async read(agentId: string, relativePath: string): Promise<string> {
    const path = await this.resolve(agentId, relativePath);
    if ((await stat(path)).size > 1048576) throw new Error("file exceeds 1 MiB limit");
    return readFile(path, "utf8");
  }

  public async write(agentId: string, relativePath: string, content: string): Promise<string> {
    const path = await this.resolve(agentId, relativePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, "utf8");
    return path;
  }

  public async remove(agentId: string, relativePath: string): Promise<void> {
    const path = await this.resolve(agentId, relativePath);
    await rm(path, { force: true, recursive: false });
  }

  public async metadata(agentId: string, relativePath: string): Promise<{ bytes: number }> {
    const path = await this.resolve(agentId, relativePath);
    return { bytes: (await stat(path)).size };
  }

  public rootFor(agentId: string): Promise<string> {
    return this.ensure(agentId);
  }

  private assertAgentId(agentId: string): void {
    if (!SAFE_SEGMENT.test(agentId) || agentId === "." || agentId === ".." || /[. ]$/.test(agentId)) throw new Error(`invalid agent id: ${agentId}`);
  }

  private async rejectLinks(candidate: string): Promise<void> {
    const root = resolve(this.rootDir);
    const parts = relative(root, candidate).split(sep);
    let probe = root;
    for (const part of parts) {
      probe = join(probe, part);
      try {
        if ((await lstat(probe)).isSymbolicLink()) throw new Error("workspace symlink/reparse point denied");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  }

  private async assertRealPathInside(root: string, candidate: string): Promise<void> {
    const realRoot = await realpath(root);
    let probe = candidate;
    let realCandidate: string | undefined;
    while (!realCandidate) {
      try {
        realCandidate = await realpath(probe);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        const parent = dirname(probe);
        if (parent === probe) throw error;
        probe = parent;
      }
    }
    const realRelative = relative(realRoot, realCandidate);
    if (realRelative === ".." || realRelative.startsWith(`..${sep}`) || isAbsolute(realRelative)) {
      throw new Error("workspace path escapes the agent workspace");
    }
  }
}
