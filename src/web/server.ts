import { runDataset, validateDataset, DatasetInputError } from '../harness/dataset-runner.js';
import { evaluateRun } from '../harness/evaluate-run.js';
import { generatedFiles, generatedFile } from './generated-files.js';
import { GlobalTools } from './global-tools.js';
import { AgentTools } from './agent-tools.js';
import { DirectWorkflow } from './direct-workflow.js';
import { Uploads } from './uploads.js';
import { toolCatalog, withTools } from './tool-catalog.js';
import { learnTask, reviewRunLearning, learnRejection } from './learning.js';
import { MemoryManager } from '../memory/memory-store.js';
import { writeJsonSnapshot } from '../storage/atomic-json.js';
import { ProviderResponseError, ProviderTransportError, diagnosticSummary } from '../providers/response-diagnostics.js';
import { ExecutionError, executionFailure } from './execution-error.js';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { loadRuntimeConfig, DEFAULT_ROLES } from '../config/runtime-config.js';
import { createDefaultGateway } from '../gateway/pi-gateway.js';
import type { LlmMessage } from '../providers/provider.js';
import { ModelConnection, ConnectionInputError } from './model-connection.js';
import { TeamProfiles, TeamProfileError } from './team-profiles.js';
import { TeamWorkflow } from './team-workflow.js';
import { PhaseTwoRuntime } from '../collaboration/phase-two-runtime.js';

const config = loadRuntimeConfig();
// Runtime creation remains available even before the user enters credentials.
const gateway = createDefaultGateway({ ...config, provider:'fake', model:'fake-model' });
const connection = new ModelConnection(config);
const profiles = new TeamProfiles(config.rootDir);
const uploads = new Uploads(config.rootDir);
const globalTools=new GlobalTools(config.rootDir);
let chatRequests = 0;
const directActivities=new Map<string,string>();
let memorySyncing=false;
let toolsUpdating=false;
let configuring = false;
const assets = fileURLToPath(new URL('../../web/', import.meta.url));
const token = randomUUID();
const port = Number(process.env.PORT ?? 3000);
const active = new Set<string>();
let creating = false;
const approving = new Set<string>();
const safeError = (error: unknown) => {
  if (error instanceof ProviderResponseError || error instanceof ProviderTransportError) return executionFailure(error);
  const message = error instanceof Error ? error.message : '';
  if (/invalid JSON/i.test(message)) return '模型接口返回非 JSON 内容，请核对完整聊天地址。';
  const status = message.match(/HTTP (\d{3})/)?.[1];
  return status ? `模型接口返回 HTTP ${status}，请检查服务权限、模型或额度。`
    : /timed out/i.test(message) ? '模型请求超时，请重试。' : '操作失败，请检查输入、服务配置和运行状态。';
};
function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}
async function body(req: IncomingMessage, limit = 131072): Promise<Record<string, unknown>> {
  let size = 0; const chunks: Buffer[] = [];
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw new Error('body too large'); chunks.push(chunk); }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString());
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid body');
  return value as Record<string, unknown>;
}
const workflowForConnection = () => {
  const current = connection.snapshot();
  return new TeamWorkflow(config.rootDir, request => current.provider.complete(request), current.model);
};
async function runTeam(runId: string) {
  try {
    const c = await PhaseTwoRuntime.open(config.rootDir,runId);
    if(c.status().scenario_id === 'web-direct') {const current=connection.snapshot();await new DirectWorkflow(config.rootDir,r=>current.provider.complete(r),current.model).drive(runId);}
    else await workflowForConnection().drive(runId);
  }
  finally {
    active.delete(runId);
    const c = await PhaseTwoRuntime.open(config.rootDir, runId);
    await gateway.close(c.status());
  }
}
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return json(res, 403, { error: '仅允许本地访问' });
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
  try {
    const files: Record<string, [string, string]> = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/i18n.js':['i18n.js','text/javascript'], '/i18n-catalog.js':['i18n-catalog.js','text/javascript'], '/vendor/marked.js': ['../node_modules/marked/lib/marked.umd.js', 'text/javascript'], '/vendor/purify.js': ['../node_modules/dompurify/dist/purify.min.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
    if (req.method === 'GET' && files[url.pathname]) {
      const [filename, type] = files[url.pathname];
      const content = (await readFile(join(assets, filename), 'utf8')).replace('__TOKEN__', token);
      res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }); return res.end(content);
    }
    if (req.headers['x-workspace-token'] !== token) return json(res, 403, { error: '请刷新本地页面后重试' });
    if(req.method==='GET'&&url.pathname==='/api/chat/activity'){
      const id=directActivities.get(`${url.searchParams.get('team')}:${url.searchParams.get('agent')}`);
      return json(res,200,id?{run_id:id,activity:JSON.parse(await readFile(join(config.rootDir,'runs',id,'activity.json'),'utf8').catch(()=>'null'))}:null);
    }
    if (req.method === 'GET' && url.pathname === '/api/config') return json(res, 200, { ...connection.publicConfig(), roles:DEFAULT_ROLES });
    if (req.method === 'POST' && ['/api/config','/api/config/test','/api/config/clear'].includes(url.pathname)) {
      if (active.size || creating || chatRequests || configuring) return json(res, 409, { error:'有请求正在执行，请等待结束后修改或测试模型连接。' });
      configuring = true;
      try {
        if (url.pathname === '/api/config/clear') { connection.clear(); return json(res, 200, connection.publicConfig()); }
        const candidate = connection.candidate(await body(req));
        if (url.pathname === '/api/config/test') {
          const reply = await candidate.provider.complete({model:candidate.model, messages:[{role:'user', content:'Reply with exactly: connection-ok'}], max_tokens:128});
          if (!reply.content.trim()) return json(res, 400, {error:`连接请求成功但没有生成正文${reply.diagnostics ? `：${diagnosticSummary(reply.diagnostics)}` : ''}。`});
          return json(res, 200, {ok:true, message:'连接成功，模型已返回内容。测试配置尚未保存。'});
        }
        connection.save(candidate);
        return json(res, 200, connection.publicConfig());
      } finally { configuring = false; }
    }
    if(url.pathname==='/api/tools/settings'&&req.method==='GET')return json(res,200,await globalTools.settings());
    if(url.pathname==='/api/tools/settings'&&req.method==='POST') {
      if(active.size||chatRequests||creating||approving.size||toolsUpdating)return json(res,409,{error:'请等待正在执行的请求结束后修改全局工具。'});
      toolsUpdating=true;
      try{const b=await body(req);await globalTools.save(b.enabled,b.limits);return json(res,200,await globalTools.settings());}catch{return json(res,400,{error:'全局工具设置无效'});}
      finally{toolsUpdating=false;}
    }
    if (url.pathname === '/api/tools' && req.method === 'GET') return json(res,200,await toolCatalog());
    if (url.pathname === '/api/upload' && req.method === 'POST') {
      const b=await body(req, 2*1048576);
      try {return json(res,200,await uploads.save(b.name,b.content));} catch(error) {return json(res,400,{error:error instanceof Error?error.message:'上传失败'});}
    }
    if (url.pathname === '/api/memory' && req.method === 'GET') {
      const team=url.searchParams.get('team') || 'direct-chat';
      const roles=team==='direct-chat'?DEFAULT_ROLES:(await profiles.get(team)).roles;
      const role=roles.find(r=>r.agent_id===url.searchParams.get('agent'));
      if(!role)return json(res,400,{error:'agent 不存在'});
      const store=new MemoryManager(config.rootDir,team).forAgent(role.agent_id);
      return json(res,200,{agent:role,team,experiences:await store.listExperiences(),proposals:await store.listProposals()});
    }
    if (req.method === 'POST' && url.pathname === '/api/chat') {
      if(configuring || creating || active.size || chatRequests || memorySyncing || toolsUpdating)return json(res,409,{error:'另一个模型或工具请求正在执行，请稍后重试。'});
      chatRequests++;
      let directRun:string|undefined;
      try {
        const b=await body(req);
        const team=typeof b.team==='string'?b.team:'direct-chat';
        const roles=team==='direct-chat'?DEFAULT_ROLES:(await profiles.get(team)).roles;
        const base=roles.find(r=>r.agent_id===b.agent);
        if(!base||!Array.isArray(b.messages)||!b.messages.length||b.messages.length>60)return json(res,400,{error:'请选择 agent，并保持消息数量为 1–60 条。'});
        const messages:LlmMessage[]=[];
        for(const m of b.messages) {if(!m||!['user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>20000)return json(res,400,{error:'消息格式或长度无效'});messages.push({role:m.role,content:m.content});}
        if(messages.at(-1)?.role!=='user')return json(res,400,{error:'最后一条消息必须来自人类。'});
        const enabled=await globalTools.get();
        if(Array.isArray(b.uploads)&&b.uploads.length&&!enabled.includes('file_read'))return json(res,400,{error:'请先在全局工具设置中启用 file_read，再使用上传文件。'});
        const role=withTools(base,enabled);
        const run=await gateway.run(team,'web-direct',messages.at(-1)!.content,[role]);directRun=run.run_id;directActivities.set(`${team}:${role.agent_id}`,run.run_id);
        const c=await PhaseTwoRuntime.open(config.rootDir,run.run_id);
        await uploads.attach(run,b.uploads);
        await writeJsonSnapshot(join(config.rootDir,'runs',run.run_id,'chat-context.json'),messages);
        await c.createTask({title:'单独聊天',description:run.objective,owner_id:role.agent_id},'human');
        await c.sendMessage({message_type:'direct_message',sender_id:'human',recipient_id:role.agent_id,content:run.objective});
        await runTeam(run.run_id);
        const result=await PhaseTwoRuntime.open(config.rootDir,run.run_id);
        const content=(await result.messages.read()).filter(m=>m.sender_id===role.agent_id).at(-1)?.content || '';
        const failure=(await result.eventLog.read(run.run_id)).filter(e=>e.event_type==='run_failed').at(-1)?.payload.reason;
        return json(res,200,{run_id:run.run_id,content,state:result.status().state,error:failure,approvals:await result.approvals.list(),tools:await new AgentTools(config.rootDir,r=>connection.snapshot().provider.complete(r),'').traces(run.run_id)});
      } catch(error) {if(directRun){const c=await PhaseTwoRuntime.open(config.rootDir,directRun);await c.failRun('web',safeError(error));await c.generateReport();}throw error;} finally {chatRequests--; for(const [key,id] of directActivities)if(id===directRun)directActivities.delete(key); if(directRun) {const c=await PhaseTwoRuntime.open(config.rootDir,directRun);await gateway.close(c.status());}}
    }
    if (req.method === 'GET' && url.pathname === '/api/runs') {
      const kind=url.searchParams.get('kind');
      if(kind && !['chat','team'].includes(kind))return json(res,400,{error:'运行历史类型无效'});
      const entries = await readdir(join(config.rootDir, 'runs')).catch(() => []);
      const runs = [];
      for (const id of entries) if (/^[0-9a-f-]{36}$/i.test(id)) {
        try { const c = await PhaseTwoRuntime.open(config.rootDir, id); const r = c.status(); const type=r.scenario_id==='web-direct'?'chat':'team';if(kind&&kind!==type)continue; runs.push({ run_id: id, kind:type, team_id:r.team_id, agent_name:type==='chat'?r.roles[0]?.role:undefined, objective: r.objective, state: r.state, created_at: r.created_at }); } catch { /* Ignore incomplete directories. */ }
      }
      return json(res, 200, runs.sort((a,b) => b.created_at.localeCompare(a.created_at)));
    }
    if(url.pathname==='/api/memory/sync' && req.method==='POST') {
      if(active.size||chatRequests||creating||approving.size||memorySyncing)return json(res,409,{error:'请等待当前执行结束再同步历史记忆。'});
      memorySyncing=true;
      try {
      const entries=await readdir(join(config.rootDir,'runs')).catch(()=>[]);let count=0;
      for(const id of entries.filter(id=>/^[0-9a-f-]{36}$/i.test(id))) {
        const c=await PhaseTwoRuntime.open(config.rootDir,id);
        if(!['failed','completed'].includes(c.status().state))continue;
        count += await reviewRunLearning(c,c.status().state==='completed');
      }
      return json(res,200,{ok:true,count});
      } finally {memorySyncing=false;}
    }
    if (url.pathname === '/api/teams' && req.method === 'GET') return json(res, 200, await profiles.list());
    if (url.pathname === '/api/teams' && req.method === 'POST') {
      const b = await body(req);
      if (typeof b.team !== 'string') return json(res, 400, {error:'请输入团队 ID'});
      return json(res, 200, await profiles.save(b.team, b.agents));
    }
    if (req.method === 'POST' && url.pathname === '/api/runs') {
      if (active.size || creating || configuring || chatRequests || memorySyncing || toolsUpdating) return json(res, 409, { error: '已有团队任务正在执行，请等待完成。' });
      const b = await body(req);
      if (typeof b.objective !== 'string' || !b.objective.trim() || b.objective.length > 10000 || typeof b.team !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(b.team)) return json(res, 400, { error: '请输入目标；团队 ID 只能包含字母、数字、下划线和短横线。' });
      if(toolsUpdating)return json(res,409,{error:'正在保存全局工具，请稍后启动任务。'});
      creating = true;
      try {
        const profile = await profiles.get(b.team);
        const enabled=await globalTools.get();
        if(Array.isArray(b.uploads)&&b.uploads.length&&!enabled.includes('file_read'))return json(res,400,{error:'请先在全局工具设置中启用 file_read，再使用上传文件。'});
        const roles=profile.roles.map(r=>withTools(r,enabled));
        const run = await gateway.run(b.team, 'web-team', b.objective.trim(), roles);
        active.add(run.run_id);
        try { await uploads.attach(run,b.uploads); await workflowForConnection().initialize(run.run_id); } catch (error) { active.delete(run.run_id); const failed=await PhaseTwoRuntime.open(config.rootDir,run.run_id);await failed.failRun('web','任务输入或初始化失败，请检查上传文件。'); await failed.generateReport();await gateway.close(run); throw error; }
        void runTeam(run.run_id).catch(() => active.delete(run.run_id));
        return json(res, 202, { run_id: run.run_id });
      } finally { creating = false; }
    }
    if(req.method==='GET' && url.pathname==='/api/evaluations') {
      const ids=await readdir(join(config.rootDir,'evaluations')).catch(()=>[]);
      const summaries=[];
      for(const id of ids.filter(id=>/^[0-9a-f-]{36}$/i.test(id))){
        try{const summary=JSON.parse(await readFile(join(config.rootDir,'evaluations',id,'summary.json'),'utf8'));summaries.push(summary);}catch{/* Incomplete manifest is not listed. */}
      }
      return json(res,200,summaries.sort((a,b)=>b.created_at.localeCompare(a.created_at)));
    }
    if(req.method==='POST' && url.pathname==='/api/evaluations') {
      if(active.size||chatRequests||creating||configuring||memorySyncing||toolsUpdating)return json(res,409,{error:'请等待当前请求结束后运行测试集。'});
      const input=await body(req,1048576);
      const batch=typeof input.batch_id==='string'?input.batch_id:undefined;
      if(batch&&!/^[0-9a-f-]{36}$/i.test(batch))return json(res,400,{error:'评估批次无效'});
      const dataset:unknown=batch?JSON.parse(await readFile(join(config.rootDir,'evaluations',batch,'dataset.json'),'utf8')):input.dataset;
      validateDataset(dataset);
      const roles=typeof input.team==='string'?(await profiles.get(input.team)).roles:DEFAULT_ROLES;
      creating=true;
      try {const current=connection.snapshot();return json(res,200,await runDataset(config.rootDir,dataset,roles,r=>current.provider.complete(r),current.model,current.provider.name,batch));}
      finally {creating=false;}
    }
    const match = url.pathname.match(/^\/api\/runs\/([0-9a-f-]{36})(?:\/(approve|feedback|retry|memory|report|artifact|files|evaluation|tool-approval))?$/i);
    if (match) {
      const c = await PhaseTwoRuntime.open(config.rootDir, match[1]);
      if (req.method === 'POST' && match[2] === 'tool-approval') {
        if(active.size||chatRequests||creating||configuring||memorySyncing||toolsUpdating)return json(res,409,{error:'请求正在执行，请稍后审批。'});
        const b=await body(req);
        const approval=(await c.approvals.list()).find(a=>a.approval_id===b.id && a.state==='pending' && ['file_delete','git_commit','git_push'].includes(a.action));
        const current=connection.snapshot();const executor=new AgentTools(config.rootDir,r=>current.provider.complete(r),current.model);
        const checkpoint=approval?.task_id?await executor.pending(c,approval.task_id):null;
        if(!approval||checkpoint?.approvalId!==b.id||!['approved','rejected'].includes(String(b.decision)))return json(res,400,{error:'工具审批不存在或已经处理。'});
        if(b.decision==='approved'&&!(await globalTools.get()).includes(approval.action as import('../tools/tool-registry.js').ToolName))return json(res,409,{error:'该工具已在全局关闭，不能批准执行。可拒绝此次操作，或重新启用该工具。'});
        if(active.size||chatRequests||creating||toolsUpdating)return json(res,409,{error:'请求正在更新，请稍后审批。'});
        active.add(match[1]);
        try {
          await c.resolveApproval(approval.approval_id,b.decision as 'approved'|'rejected','human');
          if(b.decision==='rejected') {await learnTask(c,await c.tasks.get(approval.task_id!), {complete:r=>current.provider.complete(r),model:current.model});await c.failRun('human','人类拒绝工具执行。');await c.generateReport();active.delete(match[1]);}
          else if(c.status().scenario_id==='web-direct')await runTeam(match[1]);
          else {void runTeam(match[1]).catch(()=>active.delete(match[1]));return json(res,202,{ok:true});}
          const updated=await PhaseTwoRuntime.open(config.rootDir,match[1]);
          return json(res,200,{ok:true,state:updated.status().state,messages:await updated.messages.read(),approvals:await updated.approvals.list(),tools:await executor.traces(match[1])});
        } catch(error) {active.delete(match[1]);throw error;}
      }
      if (req.method === 'GET' && match[2] === 'memory') {
        const id = url.searchParams.get('agent');
        const role = c.status().roles.find(r => r.agent_id === id);
        if (!role) return json(res, 400, { error: 'agent 不存在' });
        const store = c.memoryFor(role.agent_id);
        return json(res, 200, { agent: role, team: c.status().team_id, experiences: await store.listExperiences(), proposals: await store.listProposals() });
      }
      if (req.method === 'POST' && match[2] === 'retry') {
        if (active.size || creating || configuring || chatRequests || memorySyncing || toolsUpdating || approving.has(match[1])) return json(res, 409, {error:'有运行正在更新，请稍后重试。'});
        active.add(match[1]);
        try { await workflowForConnection().retry(match[1]); }
        catch (error) {
          active.delete(match[1]);
          const reason = error instanceof ExecutionError ? error.message : '无法恢复运行，请稍后重试。';
          return json(res, 409, { error: reason });
        }
        void runTeam(match[1]).catch(() => active.delete(match[1]));
        return json(res, 202, {ok:true});
      }
      if (req.method === 'POST' && match[2] === 'feedback') {
        if (active.size || approving.has(match[1]) || creating || configuring || chatRequests || memorySyncing || toolsUpdating) return json(res, 409, { error: '运行正在更新，请稍后提交反馈' });
        const b = await body(req);
        if (typeof b.id !== 'string' || typeof b.answer !== 'string' || !b.answer.trim() || b.answer.length > 20000) return json(res, 400, { error: '请输入反馈与需求答复（最多 20000 字）' });
        if(active.size||chatRequests||creating||toolsUpdating)return json(res,409,{error:'请求正在更新，请稍后提交反馈。'});
        active.add(match[1]);
        try { await workflowForConnection().feedback(match[1], b.id, b.answer); }
        catch { active.delete(match[1]); return json(res, 409, { error: '反馈请求不存在或已处理，请刷新后重试' }); }
        void runTeam(match[1]).catch(() => active.delete(match[1]));
        return json(res, 202, { ok: true });
      }
      if (req.method === 'POST' && match[2] === 'approve') {
        if (active.size || chatRequests || memorySyncing || approving.has(match[1])) return json(res, 409, { error: '运行正在更新，请稍后重试' });
        const b = await body(req);
        const approval = (await c.approvals.list()).find(a => a.approval_id === b.id && a.state === 'pending' && a.action === 'accept_output');
        if (!approval || !['approved','rejected'].includes(String(b.decision))) return json(res, 400, { error: '审批不存在或已处理' });
        approving.add(match[1]);
        try {
          await c.resolveApproval(approval.approval_id, b.decision as 'approved' | 'rejected', 'human');
          if (b.decision === 'approved') await c.completeRun('human', '用户在网页接受最终输出');
          else await c.failRun('human', '用户拒绝最终输出');
          await reviewRunLearning(c,b.decision==='approved');
          if(b.decision==='rejected') {const current=connection.snapshot();await learnRejection(c,{complete:r=>current.provider.complete(r),model:current.model});}
          await c.generateReport();
        } finally { approving.delete(match[1]); }
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && match[2] === 'evaluation') {
        if(active.size || chatRequests || creating || configuring || memorySyncing || toolsUpdating)return json(res,409,{error:'请等待当前执行结束后评估。'});
        chatRequests++;
        try {const current=connection.snapshot();return json(res,200,await evaluateRun(config.rootDir,match[1],r=>current.provider.complete(r),current.model));}
        finally {chatRequests--;}
      }
      if (req.method === 'GET' && match[2] === 'evaluation') return json(res,200,JSON.parse(await readFile(join(config.rootDir,'runs',match[1],'evaluation.json'),'utf8').catch(()=>'null')));
      if (req.method === 'GET' && match[2] === 'files') {
        const agents = c.status().roles.map(r => r.agent_id);
        const agent = url.searchParams.get('agent');
        const path = url.searchParams.get('path');
        if (agent && path) {
          if (!agents.includes(agent)) return json(res, 400, { error: '未知 Agent' });
          return json(res, 200, await generatedFile(config.rootDir, match[1], agent, path));
        }
        return json(res, 200, await generatedFiles(config.rootDir, match[1], agents));
      }
      if (req.method === 'GET' && match[2] === 'report') {
        return json(res, 200, { content: await readFile(join(config.rootDir, 'runs', match[1], 'report.md'), 'utf8').catch(() => '报告尚未生成，请等待本次执行结束。') });
      }
      if (req.method === 'GET' && match[2] === 'artifact') {
        const result = await c.openTools().call({ agentId: c.status().roles.find(r => r.capabilities.includes('artifacts'))?.agent_id ?? '', toolName: 'artifact_read', input: { artifact_id: url.searchParams.get('id') } });
        return json(res, 200, result);
      }
      if (req.method === 'GET' && !match[2]) return json(res, 200, {
        activity:JSON.parse(await readFile(join(config.rootDir,'runs',match[1],'activity.json'),'utf8').catch(()=>'null')),
        metrics:await c.harness.metrics(match[1]),
        evaluation:JSON.parse(await readFile(join(config.rootDir,'runs',match[1],'evaluation.json'),'utf8').catch(()=>'null')),
        tools:await new AgentTools(config.rootDir,r=>connection.snapshot().provider.complete(r),'').traces(match[1]), attachments:await uploads.list(match[1]),
        chat_context:c.status().scenario_id==='web-direct'?JSON.parse(await readFile(join(config.rootDir,'runs',match[1],'chat-context.json'),'utf8').catch(()=>'[]')):undefined,
        run: c.status(), tasks: await c.tasks.list(), messages: await c.messages.read(), approvals: await c.approvals.list(),
        events: (await c.eventLog.read(match[1])).map(e => ({ event_type: e.event_type, actor_id: e.actor_id, occurred_at: e.occurred_at, phase:e.payload.phase,duration_ms:e.payload.duration_ms, reason:e.event_type === 'run_failed' || e.event_type === 'task_state_changed' ? e.payload.reason : undefined })),
        artifacts: JSON.parse(await readFile(join(config.rootDir, 'runs', match[1], 'artifacts.json'), 'utf8').catch(() => '[]')),
        interrupted: c.status().state === 'running' && !active.has(match[1]) && !creating,
      });
    }
    json(res, 404, { error: '接口不存在' });
  } catch (error) { json(res, 400, { error: error instanceof ConnectionInputError || error instanceof TeamProfileError || error instanceof DatasetInputError ? error.message : safeError(error) }); }
});
server.listen(port, '127.0.0.1', () => console.log(`本地操作台：http://127.0.0.1:${port}\n模型：${connection.publicConfig().provider} / ${connection.publicConfig().model}\nAPI key 仅在服务端使用。Ctrl+C 停止服务。`));
server.on('error', () => { console.error('启动失败，请检查端口是否被占用，可用 PORT=3001 npm run web 更换端口。'); process.exitCode = 1; });
