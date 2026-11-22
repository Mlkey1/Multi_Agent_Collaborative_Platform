import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { hasGithubToken } from '../tools/git-tools.js';
import { DEFAULT_TOOL_DEFINITIONS, type ToolName } from '../tools/tool-registry.js';
import type { RoleDefinition } from '../domain/contracts.js';
const exec = promisify(execFile);
export const SELECTABLE_TOOLS:ToolName[] = ['file_append','code_append','web_search','web_fetch','file_read','file_write','file_update','file_delete','code_write','code_test','code_execute','git_init','git_add','git_status','git_diff','git_commit','git_push'];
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
  const dockerTools = ['code_execute','code_test','git_init','git_add','git_status','git_diff','git_commit'];
  const token = hasGithubToken();
  return DEFAULT_TOOL_DEFINITIONS.filter(t=>SELECTABLE_TOOLS.includes(t.name)&&!['file_append','code_append'].includes(t.name)).map(t=>({
    ...t, available:t.name === 'git_push' ? docker && token : dockerTools.includes(t.name) ? docker : true,
    requirement:['file_write','code_write'].includes(t.name)?'启用后同时提供分段追加能力，长文件无需一次生成完整 JSON。':t.name === 'git_push'
      ? !docker ? '需要启动 Docker 并构建 macs-sandbox:phase3 镜像。' : !token ? '需要在启动服务的环境中设置 GITHUB_TOKEN。每次推送仍需人类批准。' : '每次推送需要人类批准。令牌只用于这一次 push，不会写入仓库或交给模型。'
      : dockerTools.includes(t.name) && !docker ? '需要启动 Docker 并构建 macs-sandbox:phase3 镜像。' : '',
  }));
}
