import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeJsonSnapshot } from '../storage/atomic-json.js';
import { validateTools } from './tool-catalog.js';
import type { ToolName } from '../tools/tool-registry.js';
export interface ToolLimits {max_calls:number;max_rounds:number;}
export const DEFAULT_LIMITS:ToolLimits={max_calls:32,max_rounds:12};
function limits(value:unknown):ToolLimits {
  if(value===undefined)return {...DEFAULT_LIMITS};
  const v=value as ToolLimits;
  if(!v||!Number.isInteger(v.max_calls)||v.max_calls<8||v.max_calls>128||!Number.isInteger(v.max_rounds)||v.max_rounds<4||v.max_rounds>32)throw new Error('工具预算无效：请求次数 8–128，模型轮数 4–32。');
  return {max_calls:v.max_calls,max_rounds:v.max_rounds};
}
export class GlobalTools {
  public constructor(private root:string){}
  public async settings():Promise<{enabled:ToolName[];limits:ToolLimits}> {
    try{const data=JSON.parse(await readFile(join(this.root,'settings','tools.json'),'utf8'));return {enabled:validateTools(data.enabled),limits:limits(data.limits)};}
    catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return {enabled:[],limits:{...DEFAULT_LIMITS}};throw error;}
  }
  public async get():Promise<ToolName[]> {return (await this.settings()).enabled;}
  public async save(value:unknown,budget?:unknown):Promise<ToolName[]> {
    if(!Array.isArray(value))throw new Error('全局工具设置必须为数组');
    const enabled=validateTools(value), policy=budget===undefined?(await this.settings()).limits:limits(budget);
    await mkdir(join(this.root,'settings'),{recursive:true});
    await writeJsonSnapshot(join(this.root,'settings','tools.json'),{enabled,limits:policy});return enabled;
  }
}
