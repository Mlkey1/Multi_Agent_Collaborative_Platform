import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { rootFor, LearningProvider } from './helpers/task-experience-fixtures.js';
import { DEFAULT_ROLES } from '../src/config/runtime-config.js';
import { PhaseOneRuntime } from '../src/runtime/phase-one-runtime.js';
import { PhaseTwoRuntime } from '../src/collaboration/phase-two-runtime.js';
import { PinnedPiAdapter } from '../src/pi_adapter/pi-adapter.js';
import { TeamWorkflow } from '../src/web/team-workflow.js';
import { DirectWorkflow } from '../src/web/direct-workflow.js';
import { callCollaboration } from '../src/web/collaboration-tools.js';
import { DISTILL_PROTOCOL, REVIEW_PROTOCOL } from '../src/memory/task-experience-learner.js';
import type { LlmRequest,LlmResponse } from '../src/providers/provider.js';
import { WorkspaceManager } from '../src/isolation/workspace-manager.js';

async function fixture(t: Parameters<typeof rootFor>[0], direct=false) {
  const root=await rootFor(t);const runtime=new PhaseOneRuntime(root,new PinnedPiAdapter(join(root,'runs','pi')));
  const run=await runtime.createRun({team_id:'dynamic-tests',scenario_id:direct?'web-direct':'web-team',objective:'Produce an evidence-backed text report',roles:direct?[DEFAULT_ROLES[2]]:DEFAULT_ROLES});
  t.after(()=>runtime.close(run));return {root,run,c:await PhaseTwoRuntime.open(root,run.run_id)};
}
const response=(content:string):LlmResponse=>({provider:'fake',model:'test',content,finish_reason:'stop'});

test('specialists can delegate, negotiate ownership and share only explicitly published text files',async t=>{
  const {root,run,c}=await fixture(t);
  const parent=await c.createTask({title:'Research',description:'Research the goal',owner_id:'researcher'},'human');
  await c.tasks.transition(parent.task_id,'running','scheduler');
  const delegated=await callCollaboration(c,parent,'task_delegate',{title:'Build report',description:'Use research evidence',owner_id:'builder',acceptance_criteria:'Actual Markdown report exists'});
  assert.equal(delegated.status,'ok');const child=delegated.output as {task_id:string;dependencies:string[]};
  assert.deepEqual(child.dependencies,[parent.task_id]);assert.equal((await c.tasks.ready()).length,0);
  assert.equal((await callCollaboration(c,parent,'task_reassign',{task_id:child.task_id,owner_id:'reviewer',reason:'Negotiated specialist fit'})).status,'failed');
  const coordinator=await c.createTask({title:'Coordinate',description:'Coordinate',owner_id:'coordinator'},'human');
  assert.equal((await callCollaboration(c,coordinator,'task_reassign',{task_id:child.task_id,owner_id:'reviewer',reason:'Negotiated specialist fit'})).status,'ok');
  assert.equal((await callCollaboration(c,parent,'team_message',{recipient_id:'builder',content:'Please review the findings.'})).status,'ok');
  assert.equal((await callCollaboration(c,parent,'task_delegate',{title:'Bad',description:'Bad',owner_id:'outsider',acceptance_criteria:'Bad'})).status,'failed');
  const workspaces=new WorkspaceManager(root,run.run_id);await workspaces.write('researcher','output/findings.md','# Verified findings');
  await assert.rejects(workspaces.read('builder','output/findings.md'),/ENOENT/);
  const shared=await callCollaboration(c,parent,'artifact_publish',{path:'output/findings.md'});assert.equal(shared.status,'ok');
  const artifact=shared.output as {artifact_id:string};
  const read=await callCollaboration(c,coordinator,'artifact_read',{artifact_id:artifact.artifact_id});assert.equal(read.status,'ok');assert.match(JSON.stringify(read.output),/Verified findings/);
  await workspaces.write('researcher','output/page.html','<h1>Source</h1>');
  assert.equal((await callCollaboration(c,parent,'artifact_publish',{path:'output/page.html'})).status,'failed');
  await workspaces.write('builder','work/booking.py','print("book")\n');
  const sharedCode=await callCollaboration(c,parent,'team_file_read',{agent_id:'builder',path:'booking.py'});
  assert.equal(sharedCode.status,'ok');assert.equal((sharedCode.output as {content:string}).content,'print("book")\n');
  assert.equal((await callCollaboration(c,parent,'team_file_read',{agent_id:'builder',path:'output/findings.md'})).status,'failed');
  assert.equal((await callCollaboration(c,parent,'team_file_read',{agent_id:'outsider',path:'booking.py'})).status,'failed');
});

test('dynamic plan pauses before execution, specialist delegates nested work, review can require another correction pass',async t=>{
  const {root,run}=await fixture(t);const provider=new LearningProvider();let nested=false,correction=false;
  const complete=async(request:LlmRequest):Promise<LlmResponse>=>{
    const system=request.messages[0].content;
    if(system.includes(DISTILL_PROTOCOL)||system.includes(REVIEW_PROTOCOL))return provider.complete(request);
    const current=request.messages.find(m=>m.role==='user'&&m.content.includes('当前任务 ID'))?.content??'';
    if(current.includes('当前任务：[AUTONOMOUS_PLAN]'))return provider.complete(request);
    const owner=system.match(/agent_id=([^）]+)/)?.[1];
    if(!request.messages.some(m=>m.role==='tool')&&((owner==='researcher'&&!nested)||(owner==='reviewer'&&!correction))){
      if(owner==='reviewer') {
        correction=true;
        const c=await PhaseTwoRuntime.open(root,run.run_id);
        const target=(await c.tasks.list()).find(t=>t.owner_id==='builder'&&t.kind==='execution'&&t.state==='completed')!;
        return {...response('Concrete correction required'),finish_reason:'tool_call',tool_calls:[{id:'review-changes',type:'function',function:{name:'task_review',arguments:JSON.stringify({decision:'changes_required',reason:'Evidence needs a correction.',evidence_ids:[],correction_task_ids:[target.task_id],correction_instructions:['Provide verifiable corrected text evidence.']})}}]};
      }
      nested=true;
      return {...response('Delegating required work'),finish_reason:'tool_call',tool_calls:[{id:`delegate-${owner}`,type:'function',function:{name:'task_delegate',arguments:JSON.stringify({title:'Nested analysis',description:'Provide verifiable text evidence',owner_id:'builder',acceptance_criteria:'Evidence is supplied'})}}]};
    }
    if(owner==='reviewer')return provider.complete(request);
    return response('# Evidence-backed report\nActual work summary.');
  };
  const workflow=new TeamWorkflow(root,complete,'test');await workflow.initialize(run.run_id);
  let c=await PhaseTwoRuntime.open(root,run.run_id);assert.equal((await c.tasks.list()).length,1);
  await workflow.drive(run.run_id);c=await PhaseTwoRuntime.open(root,run.run_id);
  assert.equal(c.status().state,'paused');assert.equal((await c.tasks.list()).length,3);
  assert.equal((await c.tasks.list()).filter(t=>t.kind==='execution').every(t=>t.state==='queued'),true);
  const plan=(await c.approvals.list()).find(a=>a.state==='pending')!;
  await workflow.feedback(run.run_id,plan.approval_id,'Approve the proposed task graph.');await workflow.drive(run.run_id);
  c=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(c.status().state,'paused');
  const tasks=await c.tasks.list();assert.equal(tasks.filter(t=>t.kind==='review').length,2);assert.ok(tasks.some(t=>t.title==='Nested analysis'));assert.ok(tasks.every(t=>t.state==='completed'));
  assert.equal((await c.approvals.list()).find(a=>a.state==='pending')?.action,'accept_output');
  assert.equal((await c.eventLog.read(run.run_id)).filter(e=>e.event_type==='final_output_generated').length,1);
  assert.ok((await c.harness.metrics(run.run_id)).execution_time_ms!==null);
});

test('a prose-only plan cannot be counted as actual delegation',async t=>{
  const {root,run}=await fixture(t);const learning=new LearningProvider();
  const workflow=new TeamWorkflow(root,r=>r.messages[0].content.includes(DISTILL_PROTOCOL)||r.messages[0].content.includes(REVIEW_PROTOCOL)?learning.complete(r):Promise.resolve(response('The builder will do everything.')),'test');
  await workflow.initialize(run.run_id);await workflow.drive(run.run_id);
  const c=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(c.status().state,'failed');assert.equal((await c.tasks.list()).length,1);
});

test('direct clarification pauses and the real human answer is included on resume',async t=>{
  const {root,run,c}=await fixture(t,true);const task=await c.createTask({title:'Chat',description:'Clarify the target',owner_id:'builder'},'human');
  await writeFile(join(root,'runs',run.run_id,'chat-context.json'),JSON.stringify([{role:'user',content:'Write the report.'}]));
  const learner=new LearningProvider();let answered=false;
  const complete=async(r:LlmRequest)=>{
    if(r.messages[0].content.includes(DISTILL_PROTOCOL)||r.messages[0].content.includes(REVIEW_PROTOCOL))return learner.complete(r);
    answered=r.messages.some(m=>m.role==='user'&&m.content==='Use the public dataset.');
    return response(answered?'# Report\nUsing the public dataset.':'[[ASK_HUMAN]]Which dataset?[[/ASK_HUMAN]]');
  };
  const direct=new DirectWorkflow(root,complete,'test');await direct.drive(run.run_id);
  let current=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(current.status().state,'paused');assert.equal((await current.tasks.get(task.task_id)).state,'awaiting_human');
  const approval=(await current.approvals.list()).find(a=>a.state==='pending')!;
  await new TeamWorkflow(root,complete,'test').feedback(run.run_id,approval.approval_id,'Use the public dataset.');await direct.drive(run.run_id);
  current=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(current.status().state,'completed');assert.ok(answered);
});
