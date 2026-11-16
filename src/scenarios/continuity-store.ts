import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface ContinuityEntry {
  scenario_id: string;
  task_id: string;
  title: string;
  prompt: string;
  content: string;
  artifact_filename: string;
  artifact_sha256: string;
  run_id: string;
  created_at: string;
}

export class ContinuityStore {
  public constructor(private readonly rootDir: string, private readonly teamId: string) {}

  public async list(): Promise<ContinuityEntry[]> {
    try { return JSON.parse(await readFile(this.path(), "utf8")) as ContinuityEntry[]; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
  }

  public async add(entry: ContinuityEntry): Promise<void> {
    await mkdir(join(this.rootDir, "teams", this.teamId), { recursive: true });
    const entries = (await this.list()).filter((item) => !(item.scenario_id === entry.scenario_id && item.task_id === entry.task_id));
    await writeFile(this.path(), `${JSON.stringify([...entries, entry], null, 2)}\n`, "utf8");
  }

  private path(): string { return join(this.rootDir, "teams", this.teamId, "continuity.json"); }
}
