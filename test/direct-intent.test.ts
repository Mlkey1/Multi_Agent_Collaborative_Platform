import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {readFile,writeFile} from 'node:fs/promises';
import {directIntent} from '../src/web/direct-intent.js';
import {DirectWorkflow} from '../src/web/direct-workflow.js';
import {AgentTools} from '../src/web/agent-tools.js';
import {GlobalTools} from '../src/web/global-tools.js';
import {PhaseOneRuntime} from '../src/runtime/phase-one-runtime.js';
import {PhaseTwoRuntime} from '../src/collaboration/phase-two-runtime.js';
import {PinnedPiAdapter} from '../src/pi_adapter/pi-adapter.js';
import {DEFAULT_ROLES} from '../src/config/runtime-config.js';
import {rootFor,fixture,LearningProvider} from './helpers/task-experience-fixtures.js';
import {DISTILL_PROTOCOL,REVIEW_PROTOCOL} from '../src/memory/task-experience-learner.js';
import type {LlmResponse} from '../src/providers/provider.js';
const text=(content:string):LlmResponse=>({provider:'fake',model:'test',content,finish_reason:'stop'});

test('human intent is conservative and greetings override prior work requests',()=>{
  for(const greeting of ['hello','Hello!','hi there','你好','您好！'])assert.equal(directIntent([{role:'user',content:'Create a server file'},{role:'assistant',content:'Continue building the server.'},{role:'user',content:greeting}]),'greeting');
  for(const question of ['Explain Flask','How do I create a server?','请解释如何创建文件'])assert.equal(directIntent([{role:'user',content:question}]),'conversation');
  for(const request of ['Create a Flask server','Please write coordinator.py','你好，帮我创建文件','修复一下'])assert.equal(directIntent([{role:'user',content:request}]),'execution');
  assert.equal(directIntent([{role:'user',content:'Read report.md'}]),'lookup');
  assert.equal(directIntent([{role:'assistant',content:'Create a server'},{role:'user',content:'go ahead'}]),'conversation');
  assert.equal(directIntent([{role:'user',content:'Create a server'},{role:'assistant',content:'Ready'},{role:'user',content:'go ahead'}]),'execution');
});

test('hello cannot invoke models, tools or memory learning even when all write tools are enabled',async t=>{
  const root=await rootFor(t);const runtime=new PhaseOneRuntime(root,new PinnedPiAdapter(join(root,'runs','pi')));
  const run=await runtime.createRun({team_id:'greeting',scenario_id:'web-direct',objective:'hello',roles:[{...DEFAULT_ROLES[0],prompt:'Coordinate the run. Create Flask apps.'}]});t.after(()=>runtime.close(run));
  const c=await PhaseTwoRuntime.open(root,run.run_id);await c.createTask({title:'Chat',description:'hello',owner_id:'coordinator'},'human');
  await writeFile(join(root,'runs',run.run_id,'chat-context.json'),JSON.stringify([{role:'user',content:'hello'}]));
  await new GlobalTools(root).save(['code_write','code_test','file_write']);
  await new DirectWorkflow(root,async()=>{throw new Error('Greeting must not request a model');},'test').drive(run.run_id);
  const current=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(current.status().state,'completed');
  assert.equal((await current.messages.read()).at(-1)?.content,'Hello! How can I help you?');
  const events=await current.eventLog.read(run.run_id);assert.ok(!events.some(e=>['tool_called','model_request_started','memory_update_proposed','memory_retrieved'].includes(e.event_type)));
  await assert.rejects(readFile(join(root,'workspaces',run.run_id,'coordinator','coordinator.py')),/ENOENT/);
});

test('conversation mode rejects unsolicited model operations before writing files',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);await new GlobalTools(root).save(['code_write']);
  await assert.rejects(new AgentTools(root,async r=>{
    assert.equal(r.tools,undefined);assert.match(r.messages.at(-1)!.content,/ordinary conversation/);
    return {...text(''),finish_reason:'tool_call',tool_calls:[{id:'unexpected',type:'function',function:{name:'code_write',arguments:JSON.stringify({path:'coordinator.py',content:'print(1)'})}}]};
  },'test').execute(c,task,[{role:'user',content:'Explain coordination'}],{mode:'conversation'}),/无权限/);
  await assert.rejects(readFile(join(root,'workspaces',c.status().run_id,'builder','coordinator.py')),/ENOENT/);
});

test('source files are stored under work and failed tests override a model success claim',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);await new GlobalTools(root).save(['code_write','code_test']);
  const original=c.openTools.bind(c);c.openTools=(options)=>{
    const service=original(options);const invoke=service.call.bind(service);
    service.call=async req=>{if(req.toolName==='code_test'){assert.equal(req.input.cwd,undefined);return {status:'failed',error:'syntax error',output:{status:'failed',exitCode:1}};}return invoke(req);};return service;
  };
  let round=0;
  const result=await new AgentTools(root,async()=>++round===1?{...text(''),finish_reason:'tool_call',tool_calls:[{id:'write',type:'function',function:{name:'code_write',arguments:JSON.stringify({path:'coordinator.py',content:'invalid syntax'})}},{id:'test',type:'function',function:{name:'code_test',arguments:JSON.stringify({command:'python3',args:['-m','py_compile','coordinator.py']})}}]}:text('Syntax is correct; all tests passed.'),'test').execute(c,task,[{role:'user',content:'Create and test coordinator.py'}]);
  assert.ok(result?.execution_failure);assert.match(result!.content,/Validation did not pass/);assert.doesNotMatch(result!.content,/all tests passed/);
  assert.equal(await readFile(join(root,'workspaces',c.status().run_id,'builder','work','coordinator.py'),'utf8'),'invalid syntax');
});

test('one corrective code_test can clear an earlier failed validation',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);await new GlobalTools(root).save(['code_test']);
  const original=c.openTools.bind(c);c.openTools=(options)=>{
    const service=original(options);const invoke=service.call.bind(service);
    service.call=async req=>{
      if(req.toolName!=='code_test')return invoke(req);
      return String((req.input.args as string[] | undefined)?.[0] ?? '').includes('missing.py')
        ? {status:'failed',error:'code execution failed',output:{status:'failed',exitCode:2,stderr:"can't open file '/workspace/work/work/missing.py'"}}
        : {status:'ok',output:{status:'completed',exitCode:0,stdout:'Availability listed\n'}};
    };return service;
  };
  let round=0;
  const seen:string[]=[];
  const result=await new AgentTools(root,async request=>{
    seen.push(request.messages.map(m=>m.content).join('\n'));
    round++;
    if(round===1)return {...text(''),finish_reason:'tool_call',tool_calls:[{id:'bad',type:'function',function:{name:'code_test',arguments:JSON.stringify({command:'python3',args:['work/missing.py']})}}]};
    if(round===2)return text('The script works.');
    if(round===3)return {...text(''),finish_reason:'tool_call',tool_calls:[{id:'good',type:'function',function:{name:'code_test',arguments:JSON.stringify({command:'python3',args:['booking.py','list','Room A','2026-11-25'],cwd:'work'})}}]};
    return text('code_test exited 0. Room A availability was listed.');
  },'test').execute(c,task,[{role:'user',content:'Run booking.py'}]);
  assert.equal(result?.execution_failure,undefined);
  assert.match(result!.content,/exited 0/);
  assert.match(seen[2],/最近一次 code_test 失败/);
  assert.equal(round,4);
});

test('a direct task with recorded failed validation remains failed rather than learned as success',async t=>{
  const root=await rootFor(t);const runtime=new PhaseOneRuntime(root,new PinnedPiAdapter(join(root,'runs','pi')));
  const run=await runtime.createRun({team_id:'validation',scenario_id:'web-direct',objective:'Run the syntax test',roles:[DEFAULT_ROLES[2]]});t.after(()=>runtime.close(run));
  const c=await PhaseTwoRuntime.open(root,run.run_id);const task=await c.createTask({title:'Test',description:run.objective,owner_id:'builder'},'human');
  await writeFile(join(root,'runs',run.run_id,'chat-context.json'),JSON.stringify([{role:'user',content:run.objective}]));
  await writeFile(join(root,'runs',run.run_id,'tool-trace.json'),JSON.stringify([{id:'failed-test',task_id:task.task_id,agent_id:'builder',name:'code_test',input:{command:'python3'},status:'failed',at:new Date().toISOString()}]));
  const learner=new LearningProvider();
  await new DirectWorkflow(root,r=>r.messages[0].content.includes(DISTILL_PROTOCOL)||r.messages[0].content.includes(REVIEW_PROTOCOL)?learner.complete(r):Promise.resolve(text('Syntax is correct; tests passed.')),'test').drive(run.run_id);
  const current=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(current.status().state,'failed');assert.equal((await current.tasks.get(task.task_id)).state,'failed');assert.match((await current.messages.read()).at(-1)!.content,/Validation did not pass/);
});
