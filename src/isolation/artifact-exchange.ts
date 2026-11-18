import { writeJsonSnapshot } from '../storage/atomic-json.js';
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import type { ArtifactRecord } from "../domain/contracts.js";
import { EventLog } from "../events/event-log.js";
import { WorkspaceManager } from "./workspace-manager.js";

const ALLOWED_EXTENSIONS = new Set([".md", ".txt", ".html"]);

export class ArtifactExchange {
  private readonly exchangeRoot: string;
  private readonly manifestPath: string;

  public constructor(
    private readonly runsRoot: string,
    private readonly runId: string,
    private readonly teamId: string,
    private readonly workspaces: WorkspaceManager,
    private readonly eventLog: EventLog,
    private readonly allowHtml = false,
  ) {
    this.exchangeRoot = join(runsRoot, runId, "artifact_exchange");
    this.manifestPath = join(runsRoot, runId, "artifacts.json");
  }

  public async publish(agentId: string, relativePath: string, taskId: string | null = null, sharedWith: string[] = []): Promise<ArtifactRecord> {
    const extension = extname(relativePath).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(extension)) throw new Error("only .md, .txt, and the documented .html exception may be published");
    if (extension === ".html" && !this.allowHtml) throw new Error("HTML requires the explicit scenario exception");
    const source = await this.workspaces.resolve(agentId, relativePath);
    const content = await readFile(source);
    if (content.byteLength > 1048576) throw new Error("artifact exceeds 1 MiB limit");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(content);
    if (text.includes("\0")) throw new Error("artifact must be UTF-8 text");
    if (extension === ".html" && (/<\s*(script|iframe|frame|form|object|embed|base|link|svg|math)\b/i.test(text) || /\bon\w+\s*=|javascript:|@import|url\s*\(|http-equiv\s*=/i.test(text) || /\b(?:src|href|action|poster)\s*=\s*(?!["']#)/i.test(text))) {
      throw new Error("HTML must be static and self-contained; active content or remote scripts are forbidden");
    }
    const artifactId = randomUUID();
    const filename = basename(relativePath);
    const destinationDir = join(this.exchangeRoot, artifactId);
    const destination = join(destinationDir, filename);
    await mkdir(destinationDir, { recursive: true });
    await writeFile(destination, content, { flag: "wx" });
    const artifact: ArtifactRecord = {
      artifact_id: artifactId,
      run_id: this.runId,
      task_id: taskId,
      agent_id: agentId,
      shared_with: [...new Set(["coordinator", ...sharedWith])],
      filename,
      relative_path: `artifact_exchange/${artifactId}/${filename}`,
      bytes: content.byteLength,
      sha256: createHash("sha256").update(content).digest("hex"),
      created_at: new Date().toISOString(),
    };
    const manifest = await this.list();
    await writeJsonSnapshot(this.manifestPath, [...manifest, artifact]);
    await this.eventLog.append({
      event_type: "artifact_published",
      run_id: this.runId,
      team_id: this.teamId,
      task_id: taskId,
      actor_id: agentId,
      trace_id: artifactId,
      payload: { artifact },
    });
    return artifact;
  }

  public async list(): Promise<ArtifactRecord[]> {
    try {
      return JSON.parse(await readFile(this.manifestPath, "utf8")) as ArtifactRecord[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  public async read(artifactId: string, agentId: string): Promise<{ artifact: ArtifactRecord; content: Buffer }> {
    const artifact = (await this.list()).find((candidate) => candidate.artifact_id === artifactId);
    if (!artifact) throw new Error(`artifact not found: ${artifactId}`);
    if (artifact.agent_id !== agentId && !(artifact.shared_with ?? []).includes(agentId)) throw new Error("agent is not authorized to read this artifact");
    const content = await readFile(join(this.runsRoot, this.runId, artifact.relative_path));
    if (createHash("sha256").update(content).digest("hex") !== artifact.sha256) throw new Error("artifact integrity check failed");
    return { artifact, content };
  }
}
