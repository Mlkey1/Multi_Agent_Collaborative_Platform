import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import {rootFor,LearningProvider} from './helpers/task-experience-fixtures.js';
import {PhaseOneRuntime} from '../src/runtime/phase-one-runtime.js';
import {PhaseTwoRuntime} from '../src/collaboration/phase-two-runtime.js';
import {PinnedPiAdapter} from '../src/pi_adapter/pi-adapter.js';
import {DEFAULT_ROLES} from '../src/config/runtime-config.js';
import {WorkspaceManager} from '../src/isolation/workspace-manager.js';
import {GlobalTools} from '../src/web/global-tools.js';
import {AgentTools} from '../src/web/agent-tools.js';
import {DirectWorkflow} from '../src/web/direct-workflow.js';
import {recordTaskReview} from '../src/web/task-review.js';
import {executionFailures} from '../src/web/execution-evidence.js';
import {blockingRequiredTasks} from '../src/collaboration/required-tasks.js';
import type {TaskRecord} from '../src/domain/contracts.js';
import type {LlmResponse} from '../src/providers/provider.js';
const text=(content:string):LlmResponse=>({provider:'fake',model:'fixture',finish_reason:'stop',content});
const call=(name:string,input:unknown,id:string):LlmResponse=>({...text(''),finish_reason:'tool_call',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(input)}}]});
async function setup(t:Parameters<typeof rootFor>[0],direct=false){
 const root=await rootFor(t);const first=new PhaseOneRuntime(root,new PinnedPiAdapter(join(root,'runs','pi')));
 const run=await first.createRun({team_id:'acceptance-tests',scenario_id:direct?'web-direct':'web-team',objective:'Verify task acceptance contracts',roles:direct?[DEFAULT_ROLES[2]]:DEFAULT_ROLES});t.after(()=>first.close(run));
 return {root,run,c:await PhaseTwoRuntime.open(root,run.run_id),ws:new WorkspaceManager(root,run.run_id)};
}
async function work(c:PhaseTwoRuntime,extra:Partial<TaskRecord>={}){return c.createTask({kind:'execution',title:'Text analysis',description:'Describe requirements',owner_id:'builder',...extra},'coordinator');}
const verdict=(extra:Record<string,unknown>={})=>({decision:'passed',reason:'Evidence checked',evidence_ids:[],correction_task_ids:[],correction_instructions:[],...extra});
async function artifact(c:PhaseTwoRuntime,ws:WorkspaceManager,task:TaskRecord){await ws.write('builder','output/evidence.md','# Actual saved text');const r=await c.openTools().call({agentId:'builder',taskId:task.task_id,toolName:'artifact_publish',input:{path:'output/evidence.md',shared_with:['reviewer']}});assert.equal(r.status,'ok');return (r.output as {artifact_id:string}).artifact_id;}
// Simulate only the process result here; actual file writes and workflow transitions remain real.
function mockTestResult(c:PhaseTwoRuntime){const original=c.openTools.bind(c);c.openTools=options=>{const service=original(options);const invoke=service.call.bind(service);service.call=async req=>req.toolName==='code_test'?{status:'ok',output:{status:'completed',exitCode:0,stdout:'Fixture test process exited 0',isolation:'docker'}}:invoke(req);return service;};}
async function implement(root:string,c:PhaseTwoRuntime,task:TaskRecord){
 await new GlobalTools(root).save(['code_write','code_test']);mockTestResult(c);let round=0;
 const response=await new AgentTools(root,async()=>++round===1?call('code_write',{path:'work/program.py',content:'print(42)\n'},'write-source'):round===2?call('code_test',{command:'python3',args:['program.py']},'run-test'):text('Saved source; actual fixture test result recorded.'),'fixture').execute(c,task,[{role:'user',content:'Perform this task'}]);assert.equal(response?.execution_failure,undefined);
}

test('a code task with no tool execution stays failed and cannot reach final output',async t=>{
 const {root,run,c}=await setup(t,true);const task=await work(c,{description:'Implement a Python program and run tests'});await new GlobalTools(root).save(['code_write','code_test']);
 await writeFile(join(root,'runs',run.run_id,'chat-context.json'),JSON.stringify([{role:'user',content:'Implement a Python program and run tests'}]));const learning=new LearningProvider();
 await new DirectWorkflow(root,r=>r.messages[0].content.includes('[MEMORY_')?learning.complete(r):Promise.resolve(text('Done. But no program was written and no tests were executed.')),'fixture').drive(run.run_id);
 const current=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(current.status().state,'failed');assert.equal((await current.tasks.get(task.task_id)).state,'failed');assert.ok(!(await current.eventLog.read(run.run_id)).some(e=>e.event_type==='final_output_generated'));
});

test('analysis-only work is not forced to write code or run tests',async t=>{
 const {root,c}=await setup(t);const task=await work(c,{description:'Write a guide explaining how to implement Python code and run tests; this task only documents the approach.'});await c.tasks.transition(task.task_id,'running','scheduler');
 const result=await new AgentTools(root,async()=>text('The requirements are documented here.'),'fixture').execute(c,task,[{role:'user',content:'Describe requirements'}]);assert.equal(result?.execution_failure,undefined);
});

test('real source persistence plus a successful process result satisfies the contract; deleted files do not',async t=>{
 const {root,run,c,ws}=await setup(t);const task=await work(c,{verification:{required_files:['work/program.py'],required_tools:['code_write','code_test']}});await c.tasks.transition(task.task_id,'running','scheduler');await implement(root,c,task);
 const traces=JSON.parse(await readFile(join(root,'runs',run.run_id,'tool-trace.json'),'utf8'));assert.deepEqual(await executionFailures(root,run.run_id,task,traces),[]);
 await unlink(await ws.resolve('builder','work/program.py'));assert.ok((await executionFailures(root,run.run_id,task,traces)).some(s=>s.includes('文件')));
});

test('rewriting or appending to source invalidates older tests until the task tests again', async t => {
  const { root, run, c } = await setup(t);
  const task = await work(c, { verification: { required_files: ['work/program.py'], required_tools: ['code_write', 'code_test'] } });
  await c.tasks.transition(task.task_id, 'running', 'scheduler');
  await new GlobalTools(root).save(['code_write', 'code_test']);
  mockTestResult(c);

  const tracePath = join(root, 'runs', run.run_id, 'tool-trace.json');
  const checkEvidence = async () => executionFailures(root, run.run_id, task, JSON.parse(await readFile(tracePath, 'utf8')));
  const runTests = (id: string) => call('code_test', { command: 'python3', args: ['program.py'] }, id);
  const responses = [
    () => call('code_write', { path: 'program.py', content: 'print(42)\n' }, 'write-original'),
    () => runTests('test-original'),
    () => call('code_write', { path: 'program.py', content: 'print(43)\n' }, 'rewrite'),
    async () => {
      assert.match((await checkEvidence()).join(' '), /重新运行 code_test/);
      return runTests('test-rewrite');
    },
    () => call('code_append', { path: 'program.py', content: 'print(44)\n', expected_bytes: Buffer.byteLength('print(43)\n') }, 'append'),
    async () => {
      assert.match((await checkEvidence()).join(' '), /重新运行 code_test/);
      return runTests('test-append');
    },
    () => text('Tested the latest source.'),
  ];
  const tools = new AgentTools(root, async () => {
    const next = responses.shift();
    assert.ok(next, 'unexpected model request');
    return next();
  }, 'fixture');
  const result = await tools.execute(c, task, [{ role: 'user', content: 'Implement and test the program' }]);
  assert.equal(result?.execution_failure, undefined);
  assert.deepEqual(await checkEvidence(), []);
  assert.equal(responses.length, 0);
});

test('a successful label without an actual zero exit code is not testing evidence',async t=>{
 const {root,run,c}=await setup(t);const task=await work(c,{verification:{required_files:[],required_tools:['code_test']}});
 const failures=await executionFailures(root,run.run_id,task,[{id:'trace',task_id:task.task_id,agent_id:'builder',name:'code_test',input:{},status:'ok',at:new Date().toISOString()}]);assert.ok(failures.length);
});

test('unrelated completion cannot waive cancelled work; explicit replacement retains requirements and unblocks dependants',async t=>{
 const {c}=await setup(t);const original=await work(c,{acceptance_criteria:'Original scope must remain',verification:{required_files:['work/program.py'],required_tools:['code_test']}});await c.tasks.transition(original.task_id,'cancelled','coordinator');
 const unrelated=await work(c);await c.tasks.transition(unrelated.task_id,'running','scheduler');await c.tasks.transition(unrelated.task_id,'completed','scheduler');await assert.rejects(c.completeRun(),/incomplete/);
 await assert.rejects(c.createTask({title:'Weak optional replacement',description:'Drop scope',replaces_task_id:original.task_id,required:false},'coordinator'),/Replacement/);
 const dependent=await c.createTask({title:'Dependent review',description:'Check corrected work',owner_id:'reviewer',dependencies:[original.task_id]},'coordinator');
 const replacement=await c.createTask({title:'Actual replacement',description:'Complete original work',owner_id:'builder',replaces_task_id:original.task_id},'coordinator');assert.equal(replacement.acceptance_criteria,original.acceptance_criteria);assert.deepEqual(replacement.verification,original.verification);assert.ok(!(await c.tasks.ready()).some(t=>t.task_id===dependent.task_id));
 await c.tasks.transition(replacement.task_id,'running','scheduler');await c.tasks.transition(replacement.task_id,'completed','scheduler');assert.ok(!blockingRequiredTasks(await c.tasks.list()).some(t=>t.task_id===original.task_id));assert.ok((await c.tasks.ready()).some(t=>t.task_id===dependent.task_id));
});

test('workflow completion counts an explicit replacement chain once and retains cancelled history',async t=>{
 const {c}=await setup(t);
 const original=await work(c);
 const rate=async (done:number,total:number)=>{
  const m=await c.harness.metrics(c.status().run_id);
  assert.equal(m.required_tasks_completed,done);
  assert.equal(m.required_tasks_total,total);
  assert.equal(m.task_completion_rate,Number((100*done/total).toFixed(2)));
  return m;
 };
 await c.tasks.transition(original.task_id,'cancelled','coordinator');
 await rate(0,1);
 const first=await work(c,{replaces_task_id:original.task_id});
 await rate(0,1);
 await c.tasks.transition(first.task_id,'cancelled','coordinator');
 const second=await work(c,{replaces_task_id:first.task_id});
 await rate(0,1);
 await c.tasks.transition(second.task_id,'running','scheduler');
 await c.tasks.transition(second.task_id,'completed','scheduler');
 const completed=await rate(1,1);
 assert.equal(completed.task_metrics.length,3);
 assert.equal(completed.task_metrics.find(task=>task.task_id===original.task_id)?.state,'cancelled');
 assert.equal(completed.task_metrics.find(task=>task.task_id===second.task_id)?.replaces_task_id,first.task_id);
 assert.equal(blockingRequiredTasks(await c.tasks.list()).length,0);
 // A coincidentally identical task is not a replacement.
 const cancelled=await work(c);
 await c.tasks.transition(cancelled.task_id,'cancelled','coordinator');
 const optional=await work(c,{required:false});
 await c.tasks.transition(optional.task_id,'running','scheduler');
 await c.tasks.transition(optional.task_id,'completed','scheduler');
 await rate(1,2);
 assert.deepEqual(blockingRequiredTasks(await c.tasks.list()).map(task=>task.task_id),[cancelled.task_id]);
});

test('review changes create one real blocked correction; replay is idempotent and changed replay is rejected',async t=>{
 const {root,c}=await setup(t);const original=await work(c,{verification:{required_files:['work/program.py'],required_tools:['code_write']}});await c.tasks.transition(original.task_id,'running','scheduler');await c.tasks.transition(original.task_id,'completed','scheduler');
 const review=await c.createTask({kind:'review',title:'Review',description:'Review evidence',owner_id:'reviewer'},'scheduler');await c.tasks.transition(review.task_id,'running','scheduler');
 const input=verdict({decision:'changes_required',reason:'Actual program is missing',correction_task_ids:[original.task_id],correction_instructions:['Write the actual program and retain the original requirements.']});
 const result=await recordTaskReview(root,c,review,input);assert.equal(result.correction_task_ids.length,1);const fix=await c.tasks.get(result.correction_task_ids[0]);assert.equal(fix.owner_id,'builder');assert.deepEqual(fix.dependencies,[review.task_id]);assert.deepEqual(fix.verification,original.verification);assert.ok(!(await c.tasks.ready()).some(t=>t.task_id===fix.task_id));
 assert.deepEqual(await recordTaskReview(root,c,review,input),result);await assert.rejects(recordTaskReview(root,c,review,{...input,correction_instructions:['Different change']}),/different verdict/);assert.equal((await c.tasks.list()).filter(t=>t.correction_of_task_id===original.task_id).length,1);
 await c.tasks.transition(review.task_id,'completed','scheduler');assert.ok((await c.tasks.ready()).some(t=>t.task_id===fix.task_id));
});

test('passed review rejects invented evidence and missing execution; verified correction can pass the next review',async t=>{
 const {root,c,ws}=await setup(t);const original=await work(c,{verification:{required_files:['work/program.py'],required_tools:['code_write','code_test']}});await c.tasks.transition(original.task_id,'running','scheduler');await c.tasks.transition(original.task_id,'completed','scheduler');const evidence=await artifact(c,ws,original);
 const review=await c.createTask({kind:'review',title:'Review',description:'Review evidence',owner_id:'reviewer'},'scheduler');await c.tasks.transition(review.task_id,'running','scheduler');await assert.rejects(recordTaskReview(root,c,review,verdict({evidence_ids:['foreign-id']})),/foreign/);await assert.rejects(recordTaskReview(root,c,review,verdict({evidence_ids:[evidence]})),/实际|源码|测试|文件/);
 const changes=await recordTaskReview(root,c,review,verdict({decision:'changes_required',evidence_ids:[evidence],correction_task_ids:[original.task_id],correction_instructions:['Implement the source and execute its tests.']}));await c.tasks.transition(review.task_id,'completed','scheduler');
 const fix=await c.tasks.get(changes.correction_task_ids[0]);await c.tasks.transition(fix.task_id,'running','scheduler');await implement(root,c,fix);await c.tasks.transition(fix.task_id,'completed','scheduler');
 const next=await c.createTask({kind:'review',title:'Review again',description:'Recheck actual fixes',owner_id:'reviewer',dependencies:[fix.task_id]},'scheduler');await c.tasks.transition(next.task_id,'running','scheduler');const passed=await recordTaskReview(root,c,next,verdict({evidence_ids:[evidence]}));assert.equal(passed.decision,'passed');
});

test('review suggestions alone are rejected and only a running review owner may record a verdict',async t=>{
 const {root,c}=await setup(t);const task=await work(c);await c.tasks.transition(task.task_id,'running','scheduler');await assert.rejects(recordTaskReview(root,c,task,verdict()),/only available/);
 const review=await c.createTask({kind:'review',title:'Review',description:'Check evidence',owner_id:'reviewer'},'scheduler');await c.tasks.transition(review.task_id,'running','scheduler');
 await assert.rejects(recordTaskReview(root,c,review,verdict({decision:'changes_required'})),/concrete correction/);
 const result=await new AgentTools(root,async()=>text('Not approved. Please fix it later.'),'fixture').execute(c,review,[{role:'user',content:'Review the work'}]);assert.match(result!.execution_failure!,/task_review/);assert.equal((await c.tasks.get(review.task_id)).review,undefined);
});

test('a genuine clarification pauses a code task instead of claiming success or failing it',async t=>{
 const {root,run,c}=await setup(t,true);const task=await work(c,{description:'Implement a Python program and run tests'});
 await writeFile(join(root,'runs',run.run_id,'chat-context.json'),JSON.stringify([{role:'user',content:'Implement a Python program and run tests'}]));
 await new DirectWorkflow(root,async()=>text('[[ASK_HUMAN]]Which input format should the program use?[[/ASK_HUMAN]]'),'fixture').drive(run.run_id);
 const current=await PhaseTwoRuntime.open(root,run.run_id);assert.equal(current.status().state,'paused');assert.equal((await current.tasks.get(task.task_id)).state,'awaiting_human');assert.equal((await current.approvals.list()).find(a=>a.state==='pending')?.action,'human_feedback');
});

test('review correction limit stops further task expansion and retains the unresolved requirement',async t=>{
 const {root,c}=await setup(t);const original=await work(c);await c.tasks.transition(original.task_id,'running','scheduler');await c.tasks.transition(original.task_id,'completed','scheduler');
 for(let i=0;i<4;i++){const previous=await c.createTask({kind:'review',title:'Previous review '+i,description:'Historical fixture',owner_id:'reviewer'},'scheduler');await c.tasks.transition(previous.task_id,'running','scheduler');await c.tasks.transition(previous.task_id,'completed','scheduler');}
 const review=await c.createTask({kind:'review',title:'Fifth review',description:'Check outstanding requirements',owner_id:'reviewer'},'scheduler');await c.tasks.transition(review.task_id,'running','scheduler');
 await assert.rejects(recordTaskReview(root,c,review,verdict({decision:'changes_required',correction_task_ids:[original.task_id],correction_instructions:['More work needed']})),/limit reached/);assert.equal((await c.tasks.list()).filter(t=>t.correction_of_task_id).length,0);assert.equal((await c.tasks.get(review.task_id)).state,'running');
});
