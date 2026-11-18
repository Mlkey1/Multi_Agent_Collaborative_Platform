import type { PhaseTwoRuntime } from '../collaboration/phase-two-runtime.js';
import type { TaskRecord } from '../domain/contracts.js';

/** Learn verified execution outcomes, never promote raw model assertions as facts. */
export async function learnTask(c:PhaseTwoRuntime, task:TaskRecord, failure?:string, approve=false) {
  const events = await c.eventLog.read(c.status().run_id);
  const source = events.filter(e=>e.task_id===task.task_id && e.event_type==='task_state_changed' && ['completed','failed','cancelled'].includes(String(e.payload.to))).at(-1);
  if (!source || !task.owner_id) return;
  const store = c.memoryFor(task.owner_id);
  const existing=(await store.listProposals()).find(p=>p.experience.source_event_id===source.event_id);
  if(existing){if(approve&&existing.state==='pending')await c.reviewMemoryUpdate(task.owner_id,existing.update_id,'approved','execution-reviewer','从已完成运行补齐执行经验审核。');return;}
  const toolNames = [...new Set(events.filter(e=>e.task_id===task.task_id && e.event_type==='tool_result' && e.payload.status==='ok').map(e=>String(e.payload.tool_name)))];
  const failedTools = [...new Set(events.filter(e=>e.task_id===task.task_id && e.event_type==='tool_result' && ['failed','denied'].includes(String(e.payload.status))).map(e=>String(e.payload.tool_name)))];
  const observedFailure = failure || (failedTools.length ? `实际失败的工具：${failedTools.join(', ')}` : undefined);
  const feedback = (await c.messages.read()).filter(m=>m.sender_id==='human').slice(-2).map(m=>m.content).join('\n').slice(0,2000);
  const proposal = await c.proposeMemoryUpdate(task.owner_id,{
    task_type:task.title, input_summary:c.status().objective.slice(0,1000),
    strategy:observedFailure ? `避免将失败当作完成：${observedFailure}` : `先读取人类要求与已审核经验；${toolNames.length ? `本次成功工具：${toolNames.join(', ')}` : '本次仅生成文本，不能声称已完成外部执行。'}`,
    tool_calls:toolNames, result:failure ? '阶段执行失败，需要修正后重试。' : '阶段已生成输出；该记录仅证明执行过程，不证明所有内容正确。',
    failure_reason:observedFailure || null, human_feedback:feedback || null, applicable_when:`类似阶段 ${task.title}；${c.status().objective.slice(0,500)}`, confidence:observedFailure ? .8 : .5, source_event_id:source.event_id,
  });
  if (observedFailure || approve) await c.reviewMemoryUpdate(task.owner_id,proposal.update_id,'approved','execution-reviewer','仅审核本地事件可证明的执行经验；不采信模型自报事实。');
}
export async function reviewRunLearning(c:PhaseTwoRuntime, accepted:boolean) {
  for (const role of c.status().roles) {
    const proposals = await c.memoryFor(role.agent_id).listProposals();
    for (const p of proposals.filter(p=>p.run_id===c.status().run_id && p.state==='pending')) {
      await c.reviewMemoryUpdate(role.agent_id,p.update_id,accepted?'approved':'rejected','human',accepted?'人类接受本次交付物，保留执行经验。':'人类拒绝交付，成功经验不进入长期记忆。');
    }
  }
}

export async function learnRejection(c:PhaseTwoRuntime) {
  const source=(await c.eventLog.read(c.status().run_id)).filter(e=>e.event_type==='run_failed').at(-1);if(!source)return;
  for(const role of c.status().roles) {
    if((await c.memoryFor(role.agent_id).listProposals()).some(p=>p.experience.source_event_id===source.event_id))continue;
    await c.recordExperience(role.agent_id,{task_type:'人类验收失败',input_summary:c.status().objective.slice(0,1000),strategy:'输出必须满足人类验收要求；未被接受的交付物不能记作成功，需要先收集修改意见。',result:'人类拒绝本次最终交付。',failure_reason:'用户拒绝最终输出',human_feedback:'拒绝最终验收',applicable_when:'类似任务：'+c.status().objective.slice(0,500),confidence:.8,source_event_id:source.event_id},'execution-reviewer','仅记录人类拒绝这一可验证事实。');
  }
}
