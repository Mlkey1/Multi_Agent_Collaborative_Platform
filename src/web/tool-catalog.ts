import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DEFAULT_TOOL_DEFINITIONS, type ToolName } from '../tools/tool-registry.js';
import type { RoleDefinition } from '../domain/contracts.js';
const exec = promisify(execFile);
export const SELECTABLE_TOOLS:ToolName[] = ['web_search','web_fetch','file_read','file_write','file_update','file_delete','code_write','code_test','code_execute','git_init','git_add','git_status','git_diff','git_commit','git_push'];
export function validateTools(value:unknown):ToolName[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > SELECTABLE_TOOLS.length || value.some(x => !SELECTABLE_TOOLS.includes(x))) throw new Error('工具选择无效');
  return [...new Set(value)] as ToolName[];
}
export function withTools(role:RoleDefinition, selected:unknown):RoleDefinition {
  const tools = validateTools(selected);
  return {...role, allowed_tools:tools, capabilities:[...new Set([...role.capabilities, ...DEFAULT_TOOL_DEFINITIONS.filter(t => tools.includes(t.name)).flatMap(t=>t.requiredCapabilities)])]};
}
export async function toolCatalog() {
  let docker = false;
  try { await exec('docker',['image','inspect',process.env.MACS_DOCKER_IMAGE || 'macs-sandbox:phase3','--format','{{.Id}}'],{timeout:3000,maxBuffer:4096}); docker = true; } catch { /* Report actual availability. */ }
  return DEFAULT_TOOL_DEFINITIONS.filter(t=>SELECTABLE_TOOLS.includes(t.name)).map(t=>({
    ...t, available:t.name === 'git_push' ? false : ['code_execute','code_test','git_init','git_add','git_status','git_diff','git_commit'].includes(t.name) ? docker : true,
    requirement:t.name === 'git_push' ? '默认 Docker 禁网且没有 GitHub 凭据，push 当前不可用。' : ['code_execute','code_test','git_init','git_add','git_status','git_diff','git_commit'].includes(t.name) && !docker ? '需要启动 Docker 并构建 macs-sandbox:phase3 镜像。' : '',
  }));
}
