import { WorkspaceManager } from '../src/isolation/workspace-manager.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFile,readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { rootFor,LearningProvider } from './helpers/task-experience-fixtures.js';
import { PhaseOneRuntime } from '../src/runtime/phase-one-runtime.js';
import { PhaseTwoRuntime } from '../src/collaboration/phase-two-runtime.js';
import { PinnedPiAdapter } from '../src/pi_adapter/pi-adapter.js';
import { DEFAULT_ROLES } from '../src/config/runtime-config.js';
import { TeamWorkflow } from '../src/web/team-workflow.js';
import { DirectWorkflow } from '../src/web/direct-workflow.js';
import { DISTILL_PROTOCOL,REVIEW_PROTOCOL } from '../src/memory/task-experience-learner.js';
import type { LlmRequest,LlmResponse } from '../src/providers/provider.js';

const response=(content:string,length=false):LlmResponse=>({provider:'fake',model:'test',content,finish_reason:length?'length':'stop'});

test('team workflow continues long text through all stages while retaining human plan and acceptance gates',async t=>{
  const root=await rootFor(t);const first=new PhaseOneRuntime(root,new PinnedPiAdapter(join(root,'runs','pi')));
  const run=await first.createRun({team_id:'recovery-team',scenario_id:'web-team',objective:'Write a text report',roles:DEFAULT_ROLES});t.after(()=>first.close(run));
  const learning=new LearningProvider();let work=0;let delegated=false;
  const complete=async(r:LlmRequest)=>{
    if(r.messages[0].content.includes(DISTILL_PROTOCOL)||r.messages[0].content.includes(REVIEW_PROTOCOL))return learning.complete(r);
    if(r.messages[0].content.includes('agent_id=reviewer'))return learning.complete(r);
    if(!delegated){delegated=true;return learning.complete(r);}
    if(++work===1)return response('Plan first half. ',true);
    if(work===2)return response('Plan completed.');
    return response('Complete stage text.');
  };
  const workflow=new TeamWorkflow(root,complete,'test');await workflow.initialize(run.run_id);await workflow.drive(run.run_id);
  let c=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(c.status().state,'paused');
  assert.equal((await c.messages.read()).filter(m=>m.sender_id==='coordinator').at(-1)?.content,'Plan first half. Plan completed.');
  const plan=(await c.approvals.list()).find(a=>a.state==='pending')!;assert.equal(plan.action,'plan_feedback');
  await workflow.feedback(run.run_id,plan.approval_id,'Proceed with a text deliverable.');await workflow.drive(run.run_id);
  c=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(c.status().state,'paused');
  assert.ok((await c.tasks.list()).every(t=>t.state==='completed'));
  assert.equal((await c.approvals.list()).find(a=>a.state==='pending')?.action,'accept_output');
  assert.equal((await c.eventLog.read(run.run_id)).filter(e=>e.event_type==='run_failed').length,0);
});

test('direct chat keeps exhausted partial text failed, then resumes that text on retry',async t=>{
  const root=await rootFor(t);const first=new PhaseOneRuntime(root,new PinnedPiAdapter(join(root,'runs','pi')));
  const run=await first.createRun({team_id:'recovery-chat',scenario_id:'web-direct',objective:'Write a report',roles:[DEFAULT_ROLES[2]]});t.after(()=>first.close(run));
  let c=await PhaseTwoRuntime.open(root,run.run_id);const task=await c.createTask({title:'Chat',description:run.objective,owner_id:'builder'},'human');
  await writeFile(join(root,'runs',run.run_id,'chat-context.json'),JSON.stringify([{role:'user',content:'Write a report'}]));
  const learning=new LearningProvider();let truncated=true;
  const complete=async(r:LlmRequest)=>{
    if(r.messages[0].content.includes(DISTILL_PROTOCOL)||r.messages[0].content.includes(REVIEW_PROTOCOL))return learning.complete(r);
    return response(truncated?'part ':'done',truncated);
  };
  await new DirectWorkflow(root,complete,'test').drive(run.run_id);c=await PhaseTwoRuntime.open(root,run.run_id);
  assert.equal(c.status().state,'failed');assert.equal((await c.tasks.get(task.task_id)).state,'failed');
  assert.equal((await c.messages.read()).find(m=>m.metadata.partial)?.content,'part part part ');
  const stored=JSON.parse(await readFile(join(root,'runs',run.run_id,'response-partials',task.task_id+'.json'),'utf8'));
  assert.equal(stored.state,'partial');
  truncated=false;await new TeamWorkflow(root,complete,'test').retry(run.run_id);await new DirectWorkflow(root,complete,'test').drive(run.run_id);
  c=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(c.status().state,'completed');
  assert.equal((await c.messages.read()).filter(m=>m.sender_id==='builder').at(-1)?.content,'part part part done');
});

async function recoveryHandoff(t: Parameters<typeof rootFor>[0]) {
  const root = await rootFor(t);
  const first = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, 'runs', 'pi')));
  const run = await first.createRun({
    team_id: 'recovery-handoff', scenario_id: 'web-team', objective: 'Write a report', roles: DEFAULT_ROLES,
  });
  t.after(() => first.close(run));
  const learning = new LearningProvider();
  const workflow = new TeamWorkflow(root, request => learning.complete(request), 'test');
  await workflow.initialize(run.run_id);
  const c = await PhaseTwoRuntime.open(root, run.run_id);
  const [plan] = await c.tasks.list();
  await c.tasks.transition(plan.task_id, 'running', 'scheduler');
  const clarification = await c.requestApproval({
    requester_id: 'coordinator', action: 'plan_feedback', task_id: plan.task_id, reason: 'What should the report cover?',
  });
  await workflow.feedback(run.run_id, clarification.approval_id, 'Cover the meeting room booking rules.');
  const resumed = await PhaseTwoRuntime.open(root, run.run_id);
  await resumed.tasks.transition(plan.task_id, 'running', 'scheduler');
  await resumed.tasks.transition(plan.task_id, 'completed', 'scheduler');
  return { c: resumed, plan, run, workflow, learning };
}

test('retry after the approved plan resumes queued work in place without repeating the plan', async t => {
  const { c, plan, run, workflow, learning } = await recoveryHandoff(t);
  const work = await c.createTask({
    kind: 'execution', title: 'Write report', description: 'Describe the booking rules',
    owner_id: 'researcher', dependencies: [plan.task_id],
  }, 'coordinator');
  const approval = await c.requestApproval({
    requester_id: 'coordinator', action: 'plan_feedback', reason: 'Approve the proposed report.',
  });
  await workflow.feedback(run.run_id, approval.approval_id, 'I approve this plan.');
  const current = await PhaseTwoRuntime.open(c.rootDirectory, run.run_id);
  await current.failRun('web', 'fixture: stopped before starting queued work');
  const messages = await current.messages.read();
  const approved = await current.approvals.list();
  const files = new WorkspaceManager(c.rootDirectory, run.run_id);
  await files.write('coordinator', 'work/notes.md', 'Keep these notes.');

  await workflow.retry(run.run_id);
  const retry = await PhaseTwoRuntime.open(c.rootDirectory, run.run_id);
  assert.equal(retry.status().state, 'running');
  assert.deepEqual(await retry.tasks.ready(), await current.tasks.ready());
  assert.deepEqual(await retry.messages.read(), messages);
  assert.deepEqual(await retry.approvals.list(), approved);
  await workflow.drive(run.run_id);

  const finished = await PhaseTwoRuntime.open(c.rootDirectory, run.run_id);
  assert.equal((await finished.tasks.get(work.task_id)).state, 'completed');
  assert.equal(await files.read('coordinator', 'work/notes.md'), 'Keep these notes.');
  assert.deepEqual((await finished.tasks.list()).filter(task => task.kind === 'planning' || task.kind === 'execution').map(task => task.task_id), [plan.task_id, work.task_id]);
  assert.ok(!learning.requests.some(request => request.messages[0].content.includes('agent_id=coordinator')));
  assert.equal((await finished.approvals.list()).find(item => item.state === 'pending')?.action, 'accept_output');
});

test('retry restores missing plan approval without treating earlier clarification as permission', async t => {
  const { c, plan, run, workflow, learning } = await recoveryHandoff(t);
  const work = await c.createTask({
    kind: 'execution', title: 'Write report', description: 'Describe the booking rules',
    owner_id: 'researcher', dependencies: [plan.task_id],
  }, 'coordinator');
  await c.failRun('web', 'fixture: stopped before saving the plan approval');
  await workflow.retry(run.run_id);
  await workflow.drive(run.run_id);

  const waiting = await PhaseTwoRuntime.open(c.rootDirectory, run.run_id);
  assert.equal(waiting.status().state, 'paused');
  assert.equal((await waiting.tasks.get(work.task_id)).state, 'queued');
  assert.equal(learning.requests.length, 0);
  const approval = (await waiting.approvals.list()).find(item => item.state === 'pending');
  assert.equal(approval?.action, 'plan_feedback');
  assert.equal(approval?.task_id, null);
  await workflow.feedback(run.run_id, approval!.approval_id, 'I approve this plan.');
  await workflow.drive(run.run_id);
  assert.equal((await waiting.tasks.get(work.task_id)).state, 'completed');
  assert.equal((await waiting.tasks.list()).filter(task => task.kind === 'execution').length, 1);
});

test('retry reports pending approvals and blocked dependencies without requeueing failed work', async t => {
  const { c, plan, run, workflow } = await recoveryHandoff(t);
  const cancelled = await c.createTask({ title: 'Required inputs', description: 'Collect inputs', owner_id: 'researcher' }, 'coordinator');
  await c.tasks.transition(cancelled.task_id, 'cancelled', 'coordinator');
  const blocked = await c.createTask({
    kind: 'execution', title: 'Write report', description: 'Describe the booking rules',
    owner_id: 'researcher', dependencies: [plan.task_id, cancelled.task_id],
  }, 'coordinator');
  await c.tasks.transition(blocked.task_id, 'running', 'scheduler');
  await c.tasks.transition(blocked.task_id, 'failed', 'scheduler');
  const approval = await c.requestApproval({
    requester_id: 'coordinator', action: 'plan_feedback', reason: 'Approve the proposed report.',
  });
  await c.failRun('web', 'fixture: blocked work');
  await assert.rejects(workflow.retry(run.run_id), /待处理的审批或反馈/);
  await workflow.feedback(run.run_id, approval.approval_id, 'I approve this plan.');
  await assert.rejects(workflow.retry(run.run_id), /没有可执行的子任务/);
  const blockedRun = await PhaseTwoRuntime.open(c.rootDirectory, run.run_id);
  assert.equal(blockedRun.status().state, 'failed');
  assert.equal((await blockedRun.tasks.get(blocked.task_id)).state, 'failed');
});
