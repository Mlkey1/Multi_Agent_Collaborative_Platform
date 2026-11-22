import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fixture} from './helpers/task-experience-fixtures.js';
import {AgentTools} from '../src/web/agent-tools.js';
import {GlobalTools} from '../src/web/global-tools.js';
import {WorkspaceManager} from '../src/isolation/workspace-manager.js';
import type {LlmResponse,LlmToolCall} from '../src/providers/provider.js';
const response=(calls?:LlmToolCall[]):LlmResponse=>({provider:'fake',model:'test',content:calls?'':'Files saved.',finish_reason:calls?'tool_call':'stop',...(calls?{tool_calls:calls}:{})});
const call=(name:string,input:unknown,id:string):LlmToolCall=>({id,type:'function',function:{name,arguments:JSON.stringify(input)}});

test('valid large document/code writes and appends persist without chunk_too_large or regeneration',async t=>{
  const {root,runtime:c,request}=await fixture(t,'queued');const task=await c.tasks.get(request.taskId);
  await new GlobalTools(root).save(['file_write','code_write']);await c.tasks.transition(task.task_id,'running','test');
  // A multibyte character crosses the backend's 64 KiB boundary.
  const content='a'.repeat(65535)+'中文🙂'.repeat(1024),extra='研究🙂'.repeat(3000);let requests=0;
  const executor=new AgentTools(root,async r=>{
    requests++;
    const definitions=r.tools as {function:{name:string;parameters:{properties:{content?:{maxLength:number}}}}}[];
    for(const name of ['file_write','code_write','file_append','code_append'])assert.equal(definitions.find(d=>d.function.name===name)?.function.parameters.properties.content?.maxLength,1048576);
    if(requests===1)return response([call('file_write',{path:'work/report.md',content},'document'),call('code_write',{path:'work/source.py',content},'code')]);
    if(requests===2){
      const results=r.messages.filter(m=>m.role==='tool').map(m=>JSON.parse(m.content));assert.equal(results[0].output.bytes,Buffer.byteLength(content));
      return response([call('file_append',{path:'work/report.md',content:extra,expected_bytes:Buffer.byteLength(content)},'append-document'),call('code_append',{path:'work/source.py',content:extra,expected_bytes:Buffer.byteLength(content)},'append-code')]);
    }
    assert.equal(requests,3,'No recovery model requests should be needed for valid large JSON');return response();
  },'test');
  await executor.execute(c,task,[{role:'user',content:'Save the provided files.'}]);
  for(const name of ['report.md','source.py'])assert.equal(await readFile(join(root,'workspaces',c.status().run_id,'builder','work',name),'utf8'),content+extra);
  assert.ok((await executor.traces(c.status().run_id)).every(trace=>trace.status==='ok'));
  assert.deepEqual((await readdir(join(root,'workspaces',c.status().run_id,'builder','work'))).sort(),['report.md','source.py']);
});

test('oversized replacements and appends preserve the existing file and its byte offset',async t=>{
  const {root,runtime:c}=await fixture(t,'queued');const ws=new WorkspaceManager(root,c.status().run_id);
  await ws.write('builder','work/existing.md','Original text');
  await assert.rejects(ws.write('builder','work/existing.md','x'.repeat(1048577)),/1 MiB/);
  assert.equal(await ws.read('builder','work/existing.md'),'Original text');
  const full='a'.repeat(1048575);await ws.write('builder','work/full.md',full);
  await assert.rejects(ws.append('builder','work/full.md','中文',1048575),/1 MiB/);
  assert.equal(await ws.read('builder','work/full.md'),full);
  await assert.rejects(ws.append('builder','work/existing.md','more',0),/size changed/);
  assert.equal(await ws.read('builder','work/existing.md'),'Original text');
});
