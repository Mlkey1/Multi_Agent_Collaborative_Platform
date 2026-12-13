import { GlobalTools } from '../web/global-tools.js';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import type { RoleDefinition } from '../domain/contracts.js';
import type { LlmRequest, LlmResponse } from '../providers/provider.js';
import { PhaseOneRuntime } from '../runtime/phase-one-runtime.js';
import { PhaseTwoRuntime } from '../collaboration/phase-two-runtime.js';
import { effectiveRequiredTasks } from '../collaboration/required-tasks.js';
import { PinnedPiAdapter } from '../pi_adapter/pi-adapter.js';
import { TeamWorkflow } from '../web/team-workflow.js';
import { writeJsonSnapshot } from '../storage/atomic-json.js';
import { evaluateRun, type EvaluationResult, type FileAssertion } from './evaluate-run.js';

export class DatasetInputError extends Error {}

export interface DatasetCase { id: string; objective: string; acceptance_criteria: string[]; file_assertions?: FileAssertion[]; plan_feedback?: string; memory?: 'enabled' | 'disabled'; }
export interface Dataset { name: string; cases: DatasetCase[]; }
interface CaseRecord { id:string; run_id:string; memory:'enabled'|'disabled'; state:string; plan_response_used?:boolean; evaluation?:EvaluationResult; execution_time_ms?:number|null; elapsed_time_ms?:number|null; workflow_tasks_total?:number; workflow_tasks_completed?:number; quality_tasks_total?:number; human_wait_time_ms?:number; memory_retrieved?:number; memory_saved?:number; failures?:number; error?:string; }
export interface DatasetReport { batch_id:string; name:string; dataset_sha256:string; provider:string; model:string; roles:RoleDefinition[]; tool_settings:Awaited<ReturnType<GlobalTools["settings"]>>; created_at:string; updated_at:string; cases:CaseRecord[]; total_cases:number; complete:boolean; }
export function validateDataset(value: unknown): asserts value is Dataset {
  const dataset=value as Dataset;
  if(!dataset||typeof dataset.name!=='string'||!dataset.name.trim()||!Array.isArray(dataset.cases)||!dataset.cases.length||dataset.cases.length>200)throw new DatasetInputError('Dataset requires a name and 1–200 cases');
  const ids=new Set<string>();
  for(const item of dataset.cases){
    if(!item||typeof item.id!=='string'||!item.id.trim()||ids.has(item.id)||typeof item.objective!=='string'||!item.objective.trim()||!Array.isArray(item.acceptance_criteria)||!item.acceptance_criteria.length||item.acceptance_criteria.some(c=>typeof c!=='string'||!c.trim())||(item.memory!==undefined&&!['enabled','disabled'].includes(item.memory))||(item.plan_feedback!==undefined&&typeof item.plan_feedback!=='string'))throw new DatasetInputError('Invalid or duplicate dataset case');
    ids.add(item.id);
    if(item.file_assertions!==undefined && (!Array.isArray(item.file_assertions)||item.file_assertions.some(a=>!a||typeof a.agent!=='string'||typeof a.path!=='string'||[a.includes,a.excludes].some(v=>v!==undefined&&(!Array.isArray(v)||v.some(s=>typeof s!=='string'))))))throw new DatasetInputError('Invalid file assertions');
  }
}

/** Resumable, sequential benchmark. Actual human approvals are never impersonated. */
export async function runDataset(root:string,dataset:Dataset,roles:RoleDefinition[],complete:(r:LlmRequest)=>Promise<LlmResponse>,model:string,provider:string,batchId?:string):Promise<DatasetReport> {
  validateDataset(dataset);
  if(!['deepseek','hkgai','fake'].includes(provider))throw new DatasetInputError('Only DeepSeek/HKGAI are allowed (fake is for infrastructure tests only)');
  const id=batchId??randomUUID();if(!/^[0-9a-f-]{36}$/i.test(id))throw new DatasetInputError('Invalid batch ID');
  const folder=join(root,'evaluations',id);await mkdir(folder,{recursive:true});
  const hash=createHash('sha256').update(JSON.stringify(dataset)).digest('hex');
  let report:DatasetReport;
  const settings=await new GlobalTools(root).settings();
  if(batchId){report=JSON.parse(await readFile(join(folder,'summary.json'),'utf8'));if(report.dataset_sha256!==hash||report.provider!==provider||report.model!==model)throw new DatasetInputError('Cannot resume with changed dataset, provider or model');
    if(JSON.stringify(report.tool_settings)!==JSON.stringify(settings))throw new DatasetInputError('Tool settings changed since batch creation; restore them or start a new batch');
    roles=report.roles;
  }
  else {report={batch_id:id,name:dataset.name,dataset_sha256:hash,provider,model,roles,tool_settings:settings,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),cases:[],total_cases:dataset.cases.length,complete:false};await writeJsonSnapshot(join(folder,'dataset.json'),dataset);}
  const runtime=new PhaseOneRuntime(root,new PinnedPiAdapter(join(root,'runs','pi')));
  const workflow=new TeamWorkflow(root,complete,model);
  // Persist creation before model execution, so interruption resumes the same run.
  const save=async()=>{report.updated_at=new Date().toISOString();await writeJsonSnapshot(join(folder,'summary.json'),report);await writeFile(join(folder,'report.md'),datasetMarkdown(report),'utf8');};
  for(const item of dataset.cases){
    let record=report.cases.find(c=>c.id===item.id);
    if(!record){
      const memory=item.memory??'enabled';
      const run=await runtime.createRun({team_id:`evaluation-${id}-${memory}`,scenario_id:'web-team',objective:item.objective,roles});
      record={id:item.id,run_id:run.run_id,memory,state:'running'};report.cases.push(record);
      await writeJsonSnapshot(join(root,'runs',run.run_id,'run-policy.json'),{memory_enabled:memory==='enabled',batch_id:id,dataset_case:item.id});
      await save();
    }
    let c: PhaseTwoRuntime | undefined;
    try{
      c=await PhaseTwoRuntime.open(root,record.run_id);
      // Refresh metrics even for completed cases, but reuse an evaluation whose scope still matches.
      const cachedEvaluation = c.status().state==='completed' && record.state==='completed' ? record.evaluation : undefined;
      delete record.evaluation;
      if(c.status().state==='running'){
        await workflow.initialize(record.run_id);
        const interrupted=(await c.tasks.list()).filter(t=>t.state==='running');
        if(interrupted.length){
          for(const task of interrupted)await c.tasks.transition(task.task_id,'failed','harness','Interrupted execution; inspect checkpoints before retrying.');
          await c.failRun('harness','Benchmark interrupted during a task; uncertain operations were not replayed.');
        }else{
          await workflow.drive(record.run_id);
          c=await PhaseTwoRuntime.open(root,record.run_id);
        }
      }
      // Only the exact plan response authored in the dataset is pre-authorized.
      const plan=(await c.approvals.list()).find(a=>a.state==='pending'&&a.action==='plan_feedback');
      if(c.status().state==='paused' && plan && !record.plan_response_used && item.plan_feedback?.trim()){
        record.plan_response_used=true;await save();
        await workflow.feedback(record.run_id,plan.approval_id,item.plan_feedback);
        await workflow.drive(record.run_id);c=await PhaseTwoRuntime.open(root,record.run_id);
      }
      record.state=c.status().state;
      const metrics=await c.harness.metrics(record.run_id);record.execution_time_ms=metrics.execution_time_ms;record.human_wait_time_ms=metrics.human_wait_time_ms;record.elapsed_time_ms=metrics.run_elapsed_time_ms;record.workflow_tasks_total=metrics.required_tasks_total;record.workflow_tasks_completed=metrics.required_tasks_completed;
      const qualityTasks=effectiveRequiredTasks(await c.tasks.list()).filter(t=>t.kind!=='planning');
      record.quality_tasks_total=qualityTasks.length;
      const events=await c.eventLog.read(record.run_id);
      record.memory_retrieved=events.filter(e=>e.event_type==='memory_retrieved').reduce((n,e)=>n+Number(e.payload.result_count??0),0);
      record.memory_saved=events.filter(e=>e.event_type==='memory_update_reviewed' && e.payload.decision==='approved').length;
      record.failures=metrics.tool_failure_count;
      if(record.state==='failed')record.error=String(events.filter(e=>e.event_type==='run_failed').at(-1)?.payload.reason??'Run failed');
      else delete record.error;
      if(c.status().state==='completed'){
        const taskIds=new Set(qualityTasks.map(t=>t.task_id));
        const cachedTasks=cachedEvaluation?.criteria.filter(result=>!result.id.startsWith('goal-'))??[];
        const sameScope=cachedTasks.length===taskIds.size && cachedTasks.every(result=>taskIds.has(result.id));
        // Legacy verified results that double-counted replacements must be judged again.
        record.evaluation=cachedEvaluation && (cachedEvaluation.status==='unverified' || sameScope)
          ? cachedEvaluation
          : await evaluateRun(root,record.run_id,complete,model,item.acceptance_criteria,item.file_assertions);
      }
      await c.generateReport();
    }catch(error){record.state='failed';record.error=error instanceof Error?error.message:String(error);}
    finally {if(c)await runtime.close(c.status());}
    await save();
    if(record.state==='paused'||record.state==='running')break; // Human/tool gates remain visible in the normal UI.
  }
  report.complete=report.cases.length===dataset.cases.length&&report.cases.every(c=>['completed','failed','cancelled'].includes(c.state));
  await save();return report;
}

export function datasetMarkdown(report:DatasetReport):string {
  const finished=report.cases.filter(c=>['completed','failed','cancelled'].includes(c.state));
  const passed=finished.filter(c=>c.evaluation?.status==='passed');
  const qualityTotal=finished.reduce((sum,c)=>sum+(c.quality_tasks_total??0),0);
  const qualityPassed=finished.reduce((sum,c)=>sum+(c.evaluation?.criteria.filter(r=>!r.id.startsWith('goal-')&&r.passed).length??0),0);
  const groups=['disabled','enabled'].map(memory=>{
    const cases=finished.filter(c=>c.memory===memory),times=cases.map(c=>c.execution_time_ms).filter((n):n is number=>typeof n==='number');
    const sorted=[...times].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);const median=sorted.length?(sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2):null;
    return `| ${memory} | ${cases.length} | ${cases.filter(c=>c.evaluation?.status==='passed').length} | ${cases.length?(100*cases.filter(c=>c.evaluation?.status==='passed').length/cases.length).toFixed(2):'N/A'}% | ${times.length?(times.reduce((a,b)=>a+b,0)/times.length).toFixed(0):'N/A'} | ${median===null?'N/A':median.toFixed(0)} |`;
  });
  return [`# Dataset evaluation: ${report.name}`,'',`- Batch: ${report.batch_id}`,`- Provider/model: ${report.provider} / ${report.model}`,`- Dataset SHA-256: ${report.dataset_sha256}`,`- Complete: ${report.complete}`,`- Finished cases: ${finished.length}/${report.total_cases}`,`- Independently passed subtasks: ${qualityPassed}/${qualityTotal}`,`- Subtask quality completion rate: ${qualityTotal?(100*qualityPassed/qualityTotal).toFixed(2):'N/A'}%`,`- Independently passed goals: ${passed.length}/${finished.length}`,`- Goal completion rate: ${finished.length?(100*passed.length/finished.length).toFixed(2):'N/A'}%`,'',
    '| Memory | Finished | Passed | Goal completion | Mean output time (ms) | Median output time (ms) |','|---|---:|---:|---:|---:|---:|',...groups,'',
    '| Case | Run | Memory | State | Quality | Workflow completed/required | Output ms | Elapsed ms | Human wait ms | Retrieved lessons | Saved lessons | Tool failures |','|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...report.cases.map(c=>`| ${c.id.replace(/[|\r\n]/g,' ')} | ${c.run_id} | ${c.memory} | ${c.state} | ${c.evaluation?.status??'unverified'} | ${c.workflow_tasks_completed??0}/${c.workflow_tasks_total??0} | ${c.execution_time_ms??'pending'} | ${c.elapsed_time_ms??'pending'} | ${c.human_wait_time_ms??0} | ${c.memory_retrieved??0} | ${c.memory_saved??0} | ${c.failures??0} |`),'',
    '## Interpretation and failure modes','',
    'Completion states and independent quality are separate. Explicit required replacements supersede cancelled predecessors; cancelled work without a replacement remains required. All attempts are retained in run logs. Unverified evaluations never count as passed. Output time ends at final generation; human acceptance time is recorded separately in each run. Human/tool approvals remain mandatory. Fake-provider results are infrastructure tests, not course performance results. Memory-enabled cases reuse reviewed experience from earlier accepted cases in this batch; disabled cases retrieve and learn nothing. Compare matched cases and repeated trials before attributing differences to memory.',
    ...report.cases.filter(c=>c.error||c.evaluation?.status!=='passed').map(c=>`- ${c.id}: ${c.error??c.evaluation?.limitations??'Awaiting execution, human input or independent evaluation.'}`),'',
    'Evidence: each run retains events.jsonl, metrics.json, evaluation.json, evaluation.md and report.md. Supply the official test set and retain real model/tool logs for the final submission.',''].join('\n');
}
