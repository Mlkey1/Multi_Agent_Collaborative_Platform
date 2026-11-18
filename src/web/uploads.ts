import { mkdir, readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { writeJsonSnapshot } from '../storage/atomic-json.js';
import { WorkspaceManager } from '../isolation/workspace-manager.js';
import type { RunRecord } from '../domain/contracts.js';
const EXTENSIONS=['.md','.txt','.py','.js','.ts','.json','.csv','.yaml','.yml','.sh','.sql','.css','.html','.toml'];
interface Upload {id:string;name:string;content:string;bytes:number;}
export class Uploads {
  public constructor(private root:string){}
  public async save(name:unknown,content:unknown) {
    if(typeof name!=='string'||name.length>120||!/^[\p{L}\p{N}_]/u.test(name)||/[\\/\x00-\x1f:*?"<>|]/.test(name)||/[. ]$/.test(name)||!EXTENSIONS.includes(extname(name).toLowerCase())||typeof content!=='string'||content.includes('\0')||Buffer.byteLength(content)>1048576)throw new Error('仅支持单个 1 MiB 以内的 Markdown、纯文本或源代码文件，文件名不可包含路径。');
    const upload:Upload={id:randomUUID(),name,content,bytes:Buffer.byteLength(content)};
    await mkdir(join(this.root,'uploads'),{recursive:true});await writeJsonSnapshot(join(this.root,'uploads',`${upload.id}.json`),upload);
    return {id:upload.id,name:upload.name,bytes:upload.bytes};
  }
  public async attach(run:RunRecord,ids:unknown) {
    if(ids===undefined)return [];
    if(!Array.isArray(ids)||ids.length>5||ids.some(id=>typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)))throw new Error('上传文件选择无效（最多 5 个）。');
    const manager=new WorkspaceManager(this.root,run.run_id);const manifest=[];const names=new Set<string>();
    for(const id of ids) {
      const u:Upload=JSON.parse(await readFile(join(this.root,'uploads',`${id}.json`),'utf8'));
      if(names.has(u.name))throw new Error('上传文件名不能重复。');names.add(u.name);
      const path=`input/${u.name}`;
      for(const r of run.roles)await manager.write(r.agent_id,path,u.content);
      manifest.push({name:u.name,path,bytes:u.bytes});
    }
    await writeJsonSnapshot(join(this.root,'runs',run.run_id,'attachments.json'),manifest);return manifest;
  }
  public async list(runId:string):Promise<Array<{name:string;path:string;bytes:number}>> {try{return JSON.parse(await readFile(join(this.root,'runs',runId,'attachments.json'),'utf8'));}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return [];throw e;}}
}
