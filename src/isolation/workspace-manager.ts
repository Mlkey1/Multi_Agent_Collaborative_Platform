import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, open, realpath, rm, stat, rename, type FileHandle } from "node:fs/promises";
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
    const buffer=Buffer.from(content,'utf8');
    if(buffer.length>1048576)throw new Error('file exceeds 1 MiB limit');
    await mkdir(dirname(path), { recursive: true });
    const temporary=join(dirname(path),`.write-${randomUUID()}.tmp`);
    try {
      const file=await open(temporary,'wx',0o600);
      try {await writeChunks(file,buffer,0);await file.sync();}
      finally {await file.close();}
      await rename(temporary,path);
    } finally {await rm(temporary,{force:true});}
    return path;
  }

  /** Offset-checked append: retries cannot duplicate an already written chunk. */
  public async append(agentId: string, relativePath: string, content: string, expectedBytes: number): Promise<{path:string;bytes:number}> {
    const path=await this.resolve(agentId,relativePath);
    const file=await open(path,'r+');
    try {
      const info=await file.stat();
      if(!Number.isSafeInteger(expectedBytes)||expectedBytes<0||info.size!==expectedBytes)throw new Error(`File size changed; expected ${expectedBytes}, actual ${info.size}. Read before retrying.`);
      const buffer=Buffer.from(content,'utf8');
      if(info.size+buffer.length>1048576)throw new Error('file exceeds 1 MiB limit');
      await writeChunks(file,buffer,info.size);
      return {path,bytes:info.size+buffer.length};
    } finally {await file.close();}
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

/** Chunk raw bytes, never decode individual chunks; UTF-8 characters may straddle a boundary. */
async function writeChunks(file:FileHandle,buffer:Buffer,position:number):Promise<void> {
  let offset=0;
  while(offset<buffer.length){
    const {bytesWritten}=await file.write(buffer,offset,Math.min(65536,buffer.length-offset),position+offset);
    if(!bytesWritten)throw new Error('No file write progress');
    offset+=bytesWritten;
  }
}
