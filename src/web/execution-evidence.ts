import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TaskRecord, TaskVerification } from '../domain/contracts.js';
import type { ToolTrace } from './agent-tools.js';
import { WorkspaceManager } from '../isolation/workspace-manager.js';

export const VERIFICATION_TOOLS = ['code_write', 'code_test', 'code_execute'] as const;
/** Conservative compatibility fallback; explicit per-task contracts supply exact files/tools. */
export function verificationFor(task: TaskRecord): TaskVerification {
  const required = new Set(task.verification?.required_tools ?? []);
  if (task.kind !== 'planning' && task.kind !== 'review') {
    const text = [task.title, task.description, task.acceptance_criteria ?? ''].join(' ');
    const analysisOnly = /^(?:analy[sz]e|describe|explain|research|write (?:a |the )?(?:report|guide|specification)|produce (?:a |the )?(?:report|guide|specification)|分析|解释|整理|编写(?:说明|文档|规格))/i.test(task.description.trim());
    if (!analysisOnly && /(?:implement|create|build|write|fix|modify|develop|编写|实现|开发|修复|修改).{0,80}(?:\b(?:python|script|program|application|code|software|api|system)\b|代码|脚本|程序|软件|系统)/isu.test(text)) required.add('code_write');
    if (!analysisOnly && /(?:run|execute).{0,50}\b(?:tests?|unittest|pytest|test suite)\b|(?:运行|执行|通过).{0,30}(?:测试|单元测试)|\b(?:run|execute) (?:the )?(?:syntax|unit|integration|regression) test/isu.test(text)) required.add('code_test');
  }
  return { required_files: task.verification?.required_files ?? [], required_tools: [...required] };
}
export async function loadTraces(root: string, run: string): Promise<ToolTrace[]> {
  try { return JSON.parse(await readFile(join(root, 'runs', run, 'tool-trace.json'), 'utf8')); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e; }
}
const success = (t: ToolTrace) => ['ok','cached'].includes(t.status);
export async function executionFailures(root: string, run: string, task: TaskRecord, traces: ToolTrace[]): Promise<string[]> {
  const own = traces.filter(t => t.task_id === task.task_id && t.agent_id === task.owner_id);
  const failures: string[] = [];
  // Traces are appended in execution order, even if two operations finish in the same millisecond.
  const lastTest = own.filter(trace => trace.name === 'code_test').at(-1);
  if (lastTest && (!success(lastTest) || (lastTest.output as {exitCode?:number})?.exitCode !== 0)) {
    failures.push('最近一次 code_test 失败或缺少退出码 0 的实际执行证据');
  } else if (lastTest && own.slice(own.indexOf(lastTest) + 1).some(trace =>
    trace.status === 'ok' && (trace.name === 'code_write' || trace.name === 'code_append'))
  ) {
    failures.push('源码在最近一次测试后已修改，请重新运行 code_test 验证最新版本');
  }
  const policy = verificationFor(task);
  for (const name of policy.required_tools) {
    const candidates = own.filter(t => t.name === name && success(t));
    if (name === 'code_test') { if (!lastTest || !success(lastTest) || (lastTest.output as {exitCode?:number})?.exitCode !== 0) failures.push('任务要求实际测试，但没有成功的 code_test 执行证据'); }
    else if (name === 'code_execute') { if (!candidates.some(t => (t.output as {exitCode?:number})?.exitCode === 0)) failures.push('任务要求执行程序，但没有退出码 0 的 code_execute 证据'); }
    else if (name === 'code_write') {
      let exists = false;
      for (const trace of candidates) {
        const output = (trace.output as {path?:string})?.path;
        const input = (trace.input as {path?:string})?.path;
        const paths = [output, input, input ? 'work/'+input : undefined].filter((p):p is string=>typeof p==='string');
        for (const path of paths) {
          if (/^(input|temp)[\\/]/.test(path) || !/\.(py|js|ts|mjs|cjs|tsx|jsx|html|sql|sh|json|yaml|yml|css|toml)$/i.test(path)) continue;
          try { if (task.owner_id && (await new WorkspaceManager(root, run).read(task.owner_id,path)).trim()) exists=true; } catch { /* An old write is not evidence of a file that no longer exists. */ }
        }
      }
      if (!exists) failures.push('任务要求实现源码，但没有实际写入且仍存在的非空源码文件');
    }
  }
  if (task.owner_id) for (const path of policy.required_files) {
    try { if (!(await new WorkspaceManager(root, run).read(task.owner_id, path)).trim()) failures.push('要求的文件为空: '+path); }
    catch { failures.push('要求的文件不存在或不可读取: '+path); }
  }
  return [...new Set(failures)];
}
