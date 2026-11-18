import { mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { writeJsonSnapshot } from '../storage/atomic-json.js';
import { teamRoles } from './team-workflow.js';
import type { RoleDefinition } from '../domain/contracts.js';

export interface TeamProfile { team_id:string; roles:RoleDefinition[]; updated_at:string; }
export class TeamProfileError extends Error {}
export class TeamProfiles {
  private readonly directory:string;
  public constructor(root:string) { this.directory = join(root, 'team-profiles'); }
  private path(id:string) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw new TeamProfileError('团队 ID 只能包含 1–64 位字母、数字、下划线和短横线。');
    return join(this.directory, `${id}.json`);
  }
  public async list():Promise<TeamProfile[]> {
    const files = await readdir(this.directory).catch(() => []);
    const profiles:TeamProfile[] = [];
    for (const file of files.filter(f => /^[a-zA-Z0-9_-]+\.json$/.test(f))) profiles.push(await this.get(file.slice(0,-5)));
    return profiles.sort((a,b) => b.updated_at.localeCompare(a.updated_at));
  }
  public async get(id:string):Promise<TeamProfile> {
    try { return JSON.parse(await readFile(this.path(id), 'utf8')); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new TeamProfileError('请先在“团队设置”保存该团队的角色配置。');
      throw error;
    }
  }
  public async save(id:string, agents:unknown):Promise<TeamProfile> {
    const path = this.path(id);
    let roles:RoleDefinition[];
    try { roles = teamRoles(agents); } catch (error) { throw new TeamProfileError(error instanceof Error ? error.message : '角色配置无效'); }
    const profile = {team_id:id, roles, updated_at:new Date().toISOString()};
    await mkdir(this.directory, {recursive:true}); await writeJsonSnapshot(path, profile); return profile;
  }
}
