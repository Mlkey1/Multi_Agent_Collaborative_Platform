import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { readFile, symlink, writeFile } from 'node:fs/promises';
import { rootFor, LearningProvider } from './helpers/task-experience-fixtures.js';
import { DEFAULT_ROLES } from '../src/config/runtime-config.js';
import { PhaseOneRuntime } from '../src/runtime/phase-one-runtime.js';
import { PhaseTwoRuntime } from '../src/collaboration/phase-two-runtime.js';
import { PinnedPiAdapter } from '../src/pi_adapter/pi-adapter.js';
import { EVALUATION_PROTOCOL, evaluateRun } from '../src/harness/evaluate-run.js';
import { TeamWorkflow } from '../src/web/team-workflow.js';
import { runDataset, validateDataset } from '../src/harness/dataset-runner.js';
import type { LlmRequest,LlmResponse } from '../src/providers/provider.js';
import { generatedFiles, generatedFile } from '../src/web/generated-files.js';
import { WorkspaceManager } from '../src/isolation/workspace-manager.js';

async function completedFixture(t:Parameters<typeof rootFor>[0]) {
  const root=await rootFor(t);const runtime=new PhaseOneRuntime(root,new PinnedPiAdapter(join(root,'runs','pi')));
  const run=await runtime.createRun({team_id:'quality',scenario_id:'web-team',objective:'Produce a report with verified facts',roles:DEFAULT_ROLES});t.after(()=>runtime.close(run));
  const c=await PhaseTwoRuntime.open(root,run.run_id);const task=await c.createTask({kind:'execution',title:'Report',description:'Report',owner_id:'builder',acceptance_criteria:'Contains verified facts'},'human');
  await c.tasks.transition(task.task_id,'running','scheduler');await c.sendMessage({message_type:'group_message',sender_id:'builder',group_id:run.team_id,task_id:task.task_id,content:'# Report\nVerified facts.'});
  await c.tasks.transition(task.task_id,'completed','scheduler');
  return {root,run,c,task};
}
function judge(r:LlmRequest):Promise<LlmResponse> {
  const data=JSON.parse(r.messages[1].content);
  return Promise.resolve({provider:'deepseek',model:'mock-evaluator',finish_reason:'stop',content:JSON.stringify({criteria:data.criteria.map((c:{id:string})=>({id:c.id,passed:true,reason:'The supplied report contains the required facts.',evidence_ids:[data.messages[0].id]}))})});
}

test('quality evaluator validates criterion coverage, evidence IDs and literal file assertions independently of workflow state',async t=>{
  const {root,run}=await completedFixture(t);const ws=new WorkspaceManager(root,run.run_id);await ws.write('builder','investment_proposal.md','# Verified facts');
  const passed=await evaluateRun(root,run.run_id,judge,'mock',['Report contains verified facts'],[{agent:'builder',path:'investment_proposal.md',includes:['Verified']}]);
  assert.equal(passed.status,'passed');assert.equal(passed.human_accepted,false);assert.equal(passed.task_quality_completion_rate,100);
  const failed=await evaluateRun(root,run.run_id,judge,'mock',['Report contains verified facts'],[{agent:'builder',path:'missing.md'}]);assert.equal(failed.status,'failed');
  const fabricated=await evaluateRun(root,run.run_id,async r=>{const response=await judge(r);return {...response,content:response.content.replaceAll(JSON.parse(r.messages[1].content).messages[0].id,'foreign-private-event')};},'mock');assert.equal(fabricated.status,'unverified');
  const fake=await evaluateRun(root,run.run_id,async r=>({...await judge(r),provider:'fake'}),'fake-model');assert.equal(fake.status,'unverified');
  assert.ok((await readFile(join(root,'runs',run.run_id,'evaluation.md'),'utf8')).includes('unverified'));
});

test('independent quality assesses the effective replacement without duplicating cancelled requirements',async t=>{
  const {root,run,c,task}=await completedFixture(t);
  const original=await c.createTask({kind:'execution',title:'Required report',description:'Produce a second report',owner_id:'builder',acceptance_criteria:'Contains verified details'},'human');
  await c.tasks.transition(original.task_id,'cancelled','coordinator');
  const replacement=await c.createTask({kind:'execution',title:'Replacement report',description:'Complete the second report',owner_id:'builder',replaces_task_id:original.task_id},'coordinator');
  await c.tasks.transition(replacement.task_id,'running','scheduler');
  await c.sendMessage({message_type:'group_message',sender_id:'builder',group_id:run.team_id,task_id:replacement.task_id,content:'Verified details.'});
  await c.tasks.transition(replacement.task_id,'completed','scheduler');
  const result=await evaluateRun(root,run.run_id,request=>{
    const criteria=JSON.parse(request.messages[1].content).criteria;
    assert.deepEqual(criteria.map((criterion:{id:string})=>criterion.id),[task.task_id,replacement.task_id,'goal-1']);
    assert.equal(criteria[1].requirement,'Contains verified details');
    return judge(request);
  },'mock');
  assert.equal(result.status,'passed');
  assert.equal(result.task_quality_completion_rate,100);
});

test('generated downloads include root-level files, preserve source text and reject private inputs, symlinks and traversal',async t=>{
  const {root,run}=await completedFixture(t);const ws=new WorkspaceManager(root,run.run_id);
  await ws.write('builder','investment_proposal.md','# Proposal');await ws.write('builder','work/index.html','<h1>Hello</h1>');await ws.write('builder','input/private.md','Input');
  const files=await generatedFiles(root,run.run_id,['builder']);assert.ok(files.some(f=>f.path==='investment_proposal.md'));assert.ok(!files.some(f=>f.path.startsWith('input/')));
  assert.deepEqual(await generatedFile(root,run.run_id,'builder','work/index.html'),{filename:'index.html.txt',content:'<h1>Hello</h1>'});
  await assert.rejects(generatedFile(root,run.run_id,'builder','input/private.md'));
  await assert.rejects(generatedFile(root,run.run_id,'builder','work/../../state.json'));
  const privateDirectory = join(root, 'runs', run.run_id);
  const linkPath = 'work/leak.txt';
  const link = join(root, 'workspaces', run.run_id, 'builder', linkPath);
  let downloadPath = linkPath;
  try {
    await symlink(join(privateDirectory, 'state.json'), link, 'file');
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
    // Windows can deny file symlinks to normal users. A junction still tests a real path redirect.
    await symlink(privateDirectory, link, 'junction');
    downloadPath += '/state.json';
  }
  const linkedFiles = await generatedFiles(root, run.run_id, ['builder']);
  assert.ok(!linkedFiles.some(file => file.path === linkPath || file.path.startsWith(linkPath + '/')));
  await assert.rejects(generatedFile(root, run.run_id, 'builder', downloadPath), /symlink\/reparse point denied/);
});

test('resumable dataset execution preserves human acceptance gates and memory-disabled controls',async t=>{
  const root=await rootFor(t),provider=new LearningProvider();
  const dataset={name:'Fixture, not course results',cases:[{id:'baseline',objective:'Produce a short report',acceptance_criteria:['A standalone report exists'],memory:'disabled' as const,plan_feedback:'Proceed with the proposed text tasks.'}]};
  const first=await runDataset(root,dataset,DEFAULT_ROLES,r=>provider.complete(r),'fake-model','fake');
  assert.equal(first.complete,false);assert.equal(first.cases[0].state,'paused');
  let c=await PhaseTwoRuntime.open(root,first.cases[0].run_id);assert.equal((await c.approvals.list()).find(a=>a.state==='pending')?.action,'accept_output');
  assert.equal((await c.memoryFor('builder').listProposals()).length,0);assert.equal((await c.eventLog.read(c.status().run_id)).filter(e=>e.event_type==='memory_retrieved').length,0);
  const before=await runDataset(root,dataset,DEFAULT_ROLES,r=>provider.complete(r),'fake-model','fake',first.batch_id);assert.equal(before.complete,false);
  const approval=(await c.approvals.list()).find(a=>a.state==='pending')!;await c.resolveApproval(approval.approval_id,'approved','human');await c.completeRun('human','Actual test operator acceptance');
  const result=await runDataset(root,dataset,DEFAULT_ROLES,r=>provider.complete(r),'fake-model','fake',first.batch_id);
  assert.equal(result.complete,true);assert.equal(result.cases[0].evaluation?.status,'unverified'); // fake cannot establish course success
  assert.ok((await readFile(join(root,'evaluations',first.batch_id,'report.md'),'utf8')).includes('Goal completion rate: 0.00%'));
  await assert.rejects(runDataset(root,{...dataset,name:'Changed data'},DEFAULT_ROLES,r=>provider.complete(r),'fake-model','fake',first.batch_id),/changed dataset/);
});

test('resuming a legacy batch rejudges duplicate replacement criteria once',async t=>{
  const root=await rootFor(t), provider=new LearningProvider();
  let evaluations=0;
  const complete=(request:LlmRequest)=>{
    if(request.messages[0].content.includes(EVALUATION_PROTOCOL)){evaluations++;return judge(request);}
    return provider.complete(request);
  };
  const dataset={name:'Replacement scope fixture',cases:[{id:'scope',objective:'Produce a short report',acceptance_criteria:['A standalone report exists'],memory:'disabled' as const,plan_feedback:'Proceed with the proposed text tasks.'}]};
  const benchmark=(id?:string)=>runDataset(root,dataset,DEFAULT_ROLES,complete,'mock-evaluator','deepseek',id);
  const first=await benchmark();
  const c=await PhaseTwoRuntime.open(root,first.cases[0].run_id);
  const original=await c.createTask({kind:'execution',title:'Required details',description:'Write verified details',owner_id:'builder'},'coordinator');
  await c.tasks.transition(original.task_id,'cancelled','coordinator');
  const replacement=await c.createTask({kind:'execution',title:'Replacement details',description:'Write verified details',owner_id:'builder',replaces_task_id:original.task_id},'coordinator');
  await c.tasks.transition(replacement.task_id,'running','scheduler');
  await c.sendMessage({message_type:'group_message',sender_id:'builder',group_id:c.status().team_id,task_id:replacement.task_id,content:'Verified details.'});
  await c.tasks.transition(replacement.task_id,'completed','scheduler');
  const approval=(await c.approvals.list()).find(a=>a.state==='pending' && a.action==='accept_output');
  assert.ok(approval);
  await c.resolveApproval(approval.approval_id,'approved','human');
  await c.completeRun('human','Fixture acceptance');
  const current=await benchmark(first.batch_id);
  const record=current.cases[0];
  assert.equal(record.evaluation?.status,'passed');
  assert.equal(evaluations,1);
  assert.equal(record.workflow_tasks_total,record.workflow_tasks_completed);
  assert.equal(record.quality_tasks_total,record.evaluation?.criteria.filter(r=>!r.id.startsWith('goal-')).length);
  const replacementResult=record.evaluation!.criteria.find(r=>r.id===replacement.task_id);
  assert.ok(replacementResult);
  // Simulate a legacy report that assessed both the cancelled record and its replacement.
  const legacy=structuredClone(current);
  legacy.cases[0].evaluation!.criteria.push({...replacementResult,id:original.task_id,passed:false});
  legacy.cases[0].evaluation!.status='failed';
  legacy.cases[0].workflow_tasks_total!++;
  legacy.cases[0].quality_tasks_total!++;
  await writeFile(join(root,'evaluations',first.batch_id,'summary.json'),JSON.stringify(legacy),'utf8');
  const fixed=await benchmark(first.batch_id);
  assert.equal(fixed.cases[0].evaluation?.status,'passed');
  assert.equal(fixed.cases[0].workflow_tasks_total,record.workflow_tasks_total);
  assert.equal(fixed.cases[0].quality_tasks_total,record.quality_tasks_total);
  assert.ok(!fixed.cases[0].evaluation?.criteria.some(r=>r.id===original.task_id));
  assert.equal(evaluations,2);
  await benchmark(first.batch_id);
  assert.equal(evaluations,2); // Matching cached scope must not consume another model call.
});

test('dataset rejects duplicate IDs and invalid assertion content',()=>{
  const item={id:'a',objective:'A',acceptance_criteria:['A']};
  assert.throws(()=>validateDataset({name:'Invalid',cases:[item,item]}),/Invalid/);
  assert.throws(()=>validateDataset({name:'Invalid',cases:[{...item,file_assertions:[{agent:'builder',path:'a.md',includes:[12]}]}]}),/Invalid file/);
});

test('resumed batches refresh recovered cases in place and retain unresolved failures', async t => {
  const root = await rootFor(t);
  const provider = new LearningProvider('task-error');
  const model = 'fake-model';
  const complete = (request: LlmRequest) => provider.complete(request);
  const dataset = {
    name: 'Recovery fixture',
    cases: ['recovered', 'still-failed'].map(id => ({
      id, objective: 'Produce a short report', acceptance_criteria: ['A standalone report exists'], memory: 'disabled' as const,
    })),
  };
  const benchmark = (batchId?: string) => runDataset(root, dataset, DEFAULT_ROLES, complete, model, 'fake', batchId);
  const first = await benchmark();
  const [failed, unresolved] = first.cases;
  assert.equal(first.complete, true);
  assert.equal(failed.state, 'failed');
  assert.ok(failed.error);
  assert.equal(unresolved.state, 'failed');

  provider.mode = 'normal';
  const workflow = new TeamWorkflow(root, complete, model);
  await workflow.retry(failed.run_id);
  await workflow.drive(failed.run_id);
  const planned = await PhaseTwoRuntime.open(root, failed.run_id);
  const plan = (await planned.approvals.list()).find(a => a.state === 'pending' && a.action === 'plan_feedback');
  assert.ok(plan);
  await workflow.feedback(failed.run_id, plan.approval_id, 'Fixture operator approves this plan.');
  await workflow.drive(failed.run_id);

  const waiting = await benchmark(first.batch_id);
  assert.equal(waiting.complete, false);
  assert.equal(waiting.cases[0].state, 'paused');
  assert.equal(waiting.cases[0].evaluation, undefined);
  assert.equal(waiting.cases[0].error, undefined);
  assert.equal(provider.calls(EVALUATION_PROTOCOL).length, 0);
  const run = await PhaseTwoRuntime.open(root, failed.run_id);
  const acceptance = (await run.approvals.list()).find(a => a.state === 'pending' && a.action === 'accept_output');
  assert.ok(acceptance);
  await run.resolveApproval(acceptance.approval_id, 'approved', 'human');
  await run.completeRun('human', 'Fixture operator accepts the result.');

  const refreshed = await benchmark(first.batch_id);
  assert.equal(refreshed.complete, true);
  assert.equal(refreshed.cases[0].state, 'completed');
  assert.equal(refreshed.cases[0].error, undefined);
  assert.equal(refreshed.cases[0].evaluation?.human_accepted, true);
  assert.equal(refreshed.cases[0].evaluation?.status, 'unverified');
  assert.equal(typeof refreshed.cases[0].execution_time_ms, 'number');
  assert.equal(refreshed.cases[1].state, 'failed');
  assert.equal(refreshed.cases[1].error, unresolved.error);
  assert.deepEqual(refreshed.cases.map(c => c.run_id), first.cases.map(c => c.run_id));
  const folder = join(root, 'evaluations', first.batch_id);
  assert.match(await readFile(join(folder, 'report.md'), 'utf8'), /\| recovered \| .* \| completed \| unverified \|/);
  const saved = JSON.parse(await readFile(join(folder, 'summary.json'), 'utf8'));
  assert.deepEqual(saved.cases, refreshed.cases);

  // Legacy completed summaries may still contain obsolete task counts.
  saved.cases[0].workflow_tasks_total += 2;
  saved.cases[0].quality_tasks_total += 2;
  await writeFile(join(folder, 'summary.json'), JSON.stringify(saved), 'utf8');
  const resumed = await benchmark(first.batch_id);
  assert.equal(resumed.cases[0].workflow_tasks_total, refreshed.cases[0].workflow_tasks_total);
  assert.equal(resumed.cases[0].quality_tasks_total, refreshed.cases[0].quality_tasks_total);
  assert.equal(provider.calls(EVALUATION_PROTOCOL).length, 1);
});
