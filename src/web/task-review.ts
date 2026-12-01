import { createHash } from 'node:crypto';
import type { PhaseTwoRuntime } from '../collaboration/phase-two-runtime.js';
import type { TaskRecord, TaskReview } from '../domain/contracts.js';
import { executionFailures, loadTraces } from './execution-evidence.js';
import { blockingRequiredTasks } from '../collaboration/required-tasks.js';

/** One durable verdict per review; corrections become real, bounded graph tasks. */
export async function recordTaskReview(root: string, c: PhaseTwoRuntime, current: TaskRecord, input: Record<string, unknown>): Promise<TaskReview> {
  const task = await c.tasks.get(current.task_id);
  if (task.kind !== 'review' || task.state !== 'running' || task.owner_id !== current.owner_id) throw new Error('task_review is only available to the running review task owner');
  const fingerprint=createHash('sha256').update(JSON.stringify([input.decision,input.reason,input.evidence_ids,input.correction_task_ids,input.correction_instructions])).digest('hex');
  const decision = String(input.decision);
  if (!['passed','changes_required','unverified'].includes(decision)) throw new Error('Invalid review decision');
  const reason = String(input.reason).trim();
  if (!reason || reason.length > 2000) throw new Error('A specific review reason is required');
  const ids = input.evidence_ids as string[];
  const targets = input.correction_task_ids as string[];
  const instructions = input.correction_instructions as string[];
  if (!Array.isArray(ids) || !Array.isArray(targets) || !Array.isArray(instructions) || targets.length !== instructions.length || targets.length > 3 || new Set(targets).size !== targets.length) throw new Error('Supply up to three distinct corrections with matching instructions');
  const all = await c.tasks.list();
  const traces = await loadTraces(root, c.status().run_id);
  const events = await c.eventLog.read(c.status().run_id);
  const artifacts = (await c.generateReport()).artifacts;
  const valid = new Set([...events.filter(e=>e.event_type==='tool_result').map(e=>e.event_id), ...traces.map(t=>t.id), ...artifacts.map(a=>a.artifact_id)]);
  if (ids.some(id=>!valid.has(id))) throw new Error('Unknown or foreign review evidence id');
  if (decision === 'passed') {
    if (!ids.length || targets.length) throw new Error('Passed review needs real evidence and no pending corrections');
    if (blockingRequiredTasks(all.filter(t=>t.task_id!==task.task_id)).length) throw new Error('Required work is still incomplete');
    for (const work of all.filter(t=>t.required && t.kind==='execution' && t.state==='completed' && !all.some(next=>next.required && next.state==='completed' && next.correction_of_task_id===t.task_id))) {
      const failures = await executionFailures(root, c.status().run_id, work, traces);
      if (failures.length) throw new Error(work.title+': '+failures.join('; '));
    }
  } else if (decision === 'changes_required' && !targets.length) throw new Error('Changes required must specify concrete correction tasks');
  else if (decision === 'unverified' && targets.length) throw new Error('Use changes_required when delegating corrections');
  if (task.review) {
    if (task.review.request_sha256 !== fingerprint || task.review.decision !== decision || task.review.reason !== reason || JSON.stringify(task.review.evidence_ids)!==JSON.stringify(ids)) throw new Error('A different verdict is already recorded');
    return task.review;
  }
  const originals = targets.map((id,i)=>{
    const work=all.find(t=>t.task_id===id);
    if (!work || work.kind!=='execution' || work.state!=='completed' || !work.owner_id || !instructions[i]?.trim() || instructions[i].length>4000) throw new Error('Corrections must target completed execution tasks with an owner and concrete instructions');
    return work;
  });
  if (all.length+targets.length>64 || (targets.length && all.filter(t=>t.kind==='review').length>=5)) throw new Error('Correction/review limit reached; human intervention required');
  const corrections: string[]=[];
  for (const [i,original] of originals.entries()) {
    const description='Fix the original task: '+original.description+'\nReview findings: '+instructions[i];
    const existing=(await c.tasks.list()).find(t=>t.parent_task_id===task.task_id && t.correction_of_task_id===original.task_id && t.description===description);
    const next=existing ?? await c.delegate({requester_id:task.owner_id!,owner_id:original.owner_id!,parent_task_id:task.task_id,correction_of_task_id:original.task_id,kind:'execution',title:'Correction: '+original.title,description,acceptance_criteria:original.acceptance_criteria,verification:original.verification,dependencies:[task.task_id]});
    corrections.push(next.task_id);
  }
  const review:TaskReview={request_sha256:fingerprint,decision:decision as TaskReview['decision'],reason,evidence_ids:ids,correction_task_ids:corrections};
  await c.tasks.recordReview(task.task_id,review,task.owner_id!);
  return review;
}
