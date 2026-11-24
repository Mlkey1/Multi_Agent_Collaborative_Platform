import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fixture} from './helpers/task-experience-fixtures.js';
import {GlobalTools} from '../src/web/global-tools.js';
import {AgentTools} from '../src/web/agent-tools.js';
import {WorkspaceManager} from '../src/isolation/workspace-manager.js';
import {HttpChatProvider} from '../src/providers/http-provider.js';
import type {LlmResponse,LlmToolCall} from '../src/providers/provider.js';
const response=(content='Done'):LlmResponse=>({provider:'fake',model:'test',content,finish_reason:'stop'});
const call=(name:string,input:unknown,id:string):LlmToolCall=>({id,type:'function',function:{name,arguments:JSON.stringify(input)}});
const batch=(calls:LlmToolCall[]):LlmResponse=>({...response(''),finish_reason:'tool_call',tool_calls:calls});

test('a search batch cannot bypass the six-search limit and later requests omit search tools',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);
  await new GlobalTools(root).save(['web_search']);await c.tasks.transition(task.task_id,'running','test');
  const old=globalThis.fetch;let fetches=0;globalThis.fetch=async()=>{fetches++;return new Response('<li class="b_algo"><h2><a href="https://example.com/article">Evidence</a></h2><p>Snippet</p></li>');};t.after(()=>{globalThis.fetch=old;});
  let round=0;
  const executor=new AgentTools(root,async r=>{
    if(++round===1)return batch(Array.from({length:8},(_,i)=>call('web_search',{query:`evidence ${i}`},String(i))));
    assert.ok(!r.tools?.some(tool=>(tool as {function:{name:string}}).function.name==='web_search'));
    return response();
  },'test');
  await executor.execute(c,task,[{role:'user',content:'Research the topic.'}]);assert.equal(fetches,6);
  assert.equal((await executor.traces(c.status().run_id)).filter(t=>t.status==='research_limit').length,2);
});

test('long documents use offset-checked chunks and cannot duplicate appended content on retry',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);
  await new GlobalTools(root).save(['file_write']);await c.tasks.transition(task.task_id,'running','test');let round=0;
  const executor=new AgentTools(root,async r=>{
    assert.ok(r.signal);assert.ok(r.max_tokens!<=4096);
    if(++round===1){assert.ok(r.tools?.some(tool=>(tool as {function:{name:string}}).function.name==='file_append'));return batch([call('file_write',{path:'work/report.md',content:'Hello'},'write'),call('file_append',{path:'work/report.md',content:' world',expected_bytes:5},'append')]);}
    const toolResults=r.messages.filter(m=>m.role==='tool').map(m=>JSON.parse(m.content));assert.equal(toolResults[0].output.bytes,5);assert.equal(toolResults[1].output.bytes,11);return response();
  },'test');
  await executor.execute(c,task,[{role:'user',content:'Save a report.'}]);const ws=new WorkspaceManager(root,c.status().run_id);
  assert.equal(await ws.read('builder','work/report.md'),'Hello world');
  await assert.rejects(ws.append('builder','work/report.md',' world',5),/size changed/);
  assert.equal(await ws.read('builder','work/report.md'),'Hello world');
});

test('repeated bad arguments use one short bounded summary without automatic continuation',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);
  await new GlobalTools(root).save(['file_write']);await c.tasks.transition(task.task_id,'running','test');let n=0;
  const executor=new AgentTools(root,async r=>{
    if(++n<3)return {...response(''),finish_reason:'tool_call',tool_calls:[{id:String(n),type:'function',function:{name:'file_write',arguments:'{broken'}}]};
    assert.equal(r.tools,undefined);assert.equal(r.max_tokens,1536);return {...response('Saved partial status.'),finish_reason:'length'};
  },'test');
  const result=await executor.execute(c,task,[{role:'user',content:'Save the document.'}]);assert.equal(n,3);assert.equal(result?.finish_reason,'length');
  const activity=JSON.parse(await readFile(join(root,'runs',c.status().run_id,'activity.json'),'utf8'));assert.equal(activity.phase,'summarizing');assert.equal(activity.status,'completed');
});

test('transport retries expose live activity and preserve request duration evidence',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);await c.tasks.transition(task.task_id,'running','test');let n=0;
  const provider=new HttpChatProvider({provider:'deepseek',endpoint:'https://example.com/chat/completions',apiKey:'test-key',defaultModel:'test',retryDelayMs:0,fetchImpl:async()=>{
    if(++n===1)return new Response('{}',{status:503});
    const activity=JSON.parse(await readFile(join(root,'runs',c.status().run_id,'activity.json'),'utf8'));assert.equal(activity.phase,'retrying');assert.equal(activity.attempt,1);
    return new Response(JSON.stringify({choices:[{message:{content:'Done'},finish_reason:'stop'}]}));
  }});
  await new AgentTools(root,r=>provider.complete(r),'test').execute(c,task,[{role:'user',content:'Complete the task.'}]);
  const events=await c.eventLog.read(c.status().run_id);assert.ok(events.some(e=>e.event_type==='model_request_retrying'));assert.ok(events.some(e=>e.event_type==='model_request_finished'&&typeof e.payload.duration_ms==='number'));
});
