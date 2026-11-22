import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture } from './helpers/task-experience-fixtures.js';
import { GlobalTools } from '../src/web/global-tools.js';
import { AgentTools } from '../src/web/agent-tools.js';
import type { LlmRequest,LlmResponse,LlmToolCall } from '../src/providers/provider.js';

const text=(content='Text deliverable'):LlmResponse=>({provider:'fake',model:'test',content,finish_reason:'stop'});
const call=(name:string,args:string,id='call_1'):LlmToolCall=>({id,type:'function',function:{name,arguments:args}});
const tool=(calls:LlmToolCall[]):LlmResponse=>({...text(''),finish_reason:'tool_call',tool_calls:calls});
const messages=()=>[{role:'user' as const,content:'Deliver the requested text. Use tools only if needed.'}];

test('an old malformed checkpoint is consumed once, preserving completed writes across retry',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);
  await new GlobalTools(root).save(['file_write']);await c.tasks.transition(task.task_id,'running','test');
  const dir=join(root,'runs',c.status().run_id,'tool-checkpoints');await mkdir(dir,{recursive:true});
  const file=join(dir,task.task_id+'.json');
  await writeFile(file,JSON.stringify({calls:[call('file_write','{"path":"work/already.md","content":"do not repeat"}'),call('file_write','{"path":"x.md","content":"unterminated')],next:1,results:[{status:'ok'}]}));
  await assert.rejects(()=>new AgentTools(root,async()=>{throw new Error('temporary model outage');},'test').execute(c,task,messages()),/temporary model outage/);
  assert.equal(JSON.parse(await readFile(file,'utf8')).next,2);
  let calls=0;
  const result=await new AgentTools(root,async r=>{calls++;assert.match(JSON.stringify(r.messages),/未执行/);return text();},'test').execute(c,task,messages());
  assert.equal(result?.content,'Text deliverable');assert.equal(calls,1);
  const events=await c.eventLog.read(c.status().run_id);
  assert.equal(events.filter(e=>e.event_type==='tool_arguments_rejected').length,1);
  assert.equal(events.filter(e=>e.event_type==='tool_called').length,0,'Neither old completed calls nor invalid calls execute');
});

test('fresh malformed arguments are reported back, then a corrected write executes exactly once',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);
  await new GlobalTools(root).save(['file_write']);await c.tasks.transition(task.task_id,'running','test');
  let n=0;const requests:LlmRequest[]=[];
  const result=await new AgentTools(root,async r=>{
    requests.push(structuredClone(r));n++;
    if(n===1)return tool([call('file_write','{"path": "work/note.md", "content": "broken')]);
    if(n===2)return tool([call('file_write',JSON.stringify({path:'work/note.md',content:'corrected'}),'call_2')]);
    return text('Ready');
  },'test').execute(c,task,messages());
  assert.equal(result?.content,'Ready');
  assert.equal(await readFile(join(root,'workspaces',c.status().run_id,'builder','work','note.md'),'utf8'),'corrected');
  assert.ok(!requests[1].messages.some(m=>m.tool_calls?.length),'Malformed tool protocol is not replayed to the API');
  const ev=await c.eventLog.read(c.status().run_id);
  assert.equal(ev.filter(e=>e.event_type==='tool_called').length,1);
  assert.equal(ev.filter(e=>e.event_type==='tool_arguments_rejected').length,1);
});

test('repeated invalid arguments fall back to text within a bounded number of model requests',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);
  await new GlobalTools(root).save(['file_write']);await c.tasks.transition(task.task_id,'running','test');
  let n=0;
  const result=await new AgentTools(root,async r=>{
    n++;if(n<=2){assert.ok(r.tools);return tool([call('file_write','not-json','bad_'+n)]);}
    assert.equal(r.tools,undefined);return text('Text only. No external operation was executed.');
  },'test').execute(c,task,messages());
  assert.equal(n,3);assert.match(result!.content,/No external operation/);
  assert.equal((await c.eventLog.read(c.status().run_id)).filter(e=>e.event_type==='tool_called').length,0);
});

test('truncated tool JSON is never executed and is regenerated instead of concatenated',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);
  await new GlobalTools(root).save(['file_write']);await c.tasks.transition(task.task_id,'running','test');
  let n=0;
  const result=await new AgentTools(root,async()=>++n===1?{...tool([call('file_write','{"path":')]),finish_reason:'length'}:text('A concise final answer.'),'test').execute(c,task,messages());
  assert.equal(result?.content,'A concise final answer.');assert.equal(n,2);
  assert.equal((await c.eventLog.read(c.status().run_id)).filter(e=>e.event_type==='tool_called').length,0);
});

test('approval pauses still protect valid operations after malformed-call recovery',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);
  await new GlobalTools(root).save(['file_delete']);await c.tasks.transition(task.task_id,'running','test');
  const workspace=join(root,'workspaces',c.status().run_id,'builder','work');await mkdir(workspace,{recursive:true});await writeFile(join(workspace,'keep.md'),'keep');
  let n=0;
  const result=await new AgentTools(root,async()=>++n===1?tool([call('file_delete','broken')]):tool([call('file_delete','{"path":"work/keep.md"}','delete_2')]),'test').execute(c,task,messages());
  assert.equal(result,null);assert.equal(c.status().state,'paused');assert.equal(await readFile(join(workspace,'keep.md'),'utf8'),'keep');
  const pending=(await c.approvals.list()).filter(a=>a.state==='pending'&&a.action==='file_delete');assert.equal(pending.length,1);
  await c.resolveApproval(pending[0].approval_id,'approved','human');await c.tasks.transition(task.task_id,'running','test');
  const resumed=await new AgentTools(root,async()=>text('Deleted only after approval.'),'test').execute(c,await c.tasks.get(task.task_id),messages());
  assert.match(resumed!.content,/after approval/);await assert.rejects(()=>readFile(join(workspace,'keep.md')),{code:'ENOENT'});
  assert.equal((await c.eventLog.read(c.status().run_id)).filter(e=>e.event_type==='approval_consumed').length,1);
});

test('a checkpoint with an uncertain in-flight operation is never replayed automatically',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);
  await new GlobalTools(root).save(['file_write']);await c.tasks.transition(task.task_id,'running','test');
  const dir=join(root,'runs',c.status().run_id,'tool-checkpoints');await mkdir(dir,{recursive:true});
  await writeFile(join(dir,task.task_id+'.json'),JSON.stringify({calls:[call('file_write','{"path":"work/uncertain.md","content":"x"}')],next:0,results:[],executing:true}));
  let calls=0;await assert.rejects(()=>new AgentTools(root,async()=>{calls++;return text();},'test').execute(c,task,messages()),/结果不确定/);
  assert.equal(calls,0);assert.equal((await c.eventLog.read(c.status().run_id)).filter(e=>e.event_type==='tool_called').length,0);
});

test('partial text persists through failure and resumes on manual retry without tools',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');let task=await c.tasks.get(request.taskId);
  await c.tasks.transition(task.task_id,'running','test');let n=0;
  await assert.rejects(()=>new AgentTools(root,async()=>{
    if(++n===1)return {...text('Saved prefix\n'),finish_reason:'length'};
    throw new Error('model unavailable');
  },'test').execute(c,task,messages()),/model unavailable/);
  await c.tasks.transition(task.task_id,'failed','test','model unavailable');await c.failRun('test');
  await c.tasks.transition(task.task_id,'queued','human');await c.retryFailedRun();await c.tasks.transition(task.task_id,'running','test');task=await c.tasks.get(task.task_id);
  const result=await new AgentTools(root,async r=>{assert.equal(r.tools,undefined);return text('Recovered suffix');},'test').execute(c,task,messages());
  assert.equal(result?.content,'Saved prefix\nRecovered suffix');
});
