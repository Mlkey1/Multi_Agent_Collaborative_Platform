import type { PhaseTwoRuntime } from '../collaboration/phase-two-runtime.js';
import type { RoleDefinition, TaskRecord } from '../domain/contracts.js';
import type { LlmRequest, LlmResponse } from '../providers/provider.js';
import { ModelTaskExperienceLearner, proposalFingerprint, type MemoryLearningResult } from '../memory/task-experience-learner.js';
import { formatTaskMemories, TASK_MEMORY_LIMIT } from '../memory/task-memory-context.js';

export interface LearningConnection {
  complete: (request: LlmRequest) => Promise<LlmResponse>;
  model: string;
}

// Direct chats and the reviewer stage may have no other review-capable member.
// This separate review context has no tools or access to other agents' private memory.
const memoryReviewer: RoleDefinition = {
  agent_id: 'memory-reviewer', role: 'Memory reviewer', capabilities: ['review'],
  prompt: 'Independently check a different agent\'s lesson against the supplied execution evidence.',
};

export async function taskMemoryContext(c: PhaseTwoRuntime, agentId: string): Promise<string> {
  if (!await c.memoryEnabled()) return '';
  const matches = await c.retrieveMemory(agentId, { text: c.status().objective, limit: TASK_MEMORY_LIMIT });
  return formatTaskMemories(matches);
}

async function humanDecision(c: PhaseTwoRuntime, accepted: boolean): Promise<boolean> {
  if (c.status().state !== (accepted ? 'completed' : 'failed')) return false;
  return (await c.approvals.list()).some(approval => approval.action === 'accept_output' &&
    approval.state === (accepted ? 'approved' : 'rejected') && approval.resolved_by === 'human');
}

/** Replace template-based learning with the original branch's distillation and review. */
export async function learnTask(c: PhaseTwoRuntime, task: TaskRecord, connection: LearningConnection): Promise<MemoryLearningResult> {
  if (!await c.memoryEnabled()) return {status:'skipped',reason:'Memory disabled for controlled evaluation.'};
  if (!task.owner_id) return { status: 'skipped', reason: 'Task has no owner.' };
  const current = await c.tasks.get(task.task_id);
  const teamSuccess = c.status().scenario_id !== 'web-direct' && current.state === 'completed';
  const deferApproval = teamSuccess && !await humanDecision(c, true);
  return new ModelTaskExperienceLearner({ complete: connection.complete }, connection.model).learn(c, {
    agentId: task.owner_id, taskId: task.task_id, taskType: task.title,
  }, { deferApproval, reviewer: memoryReviewer });
}

/** Human acceptance may persist only proposals already approved by model review. */
export async function reviewRunLearning(c: PhaseTwoRuntime, accepted: boolean): Promise<number> {
  if (!await humanDecision(c, accepted)) return 0;
  const events = await c.eventLog.read(c.status().run_id);
  let saved = 0;
  for (const role of c.status().roles) {
    const proposals = await c.memoryFor(role.agent_id).listProposals();
    for (const proposal of proposals.filter(p => p.run_id === c.status().run_id && p.state === 'pending')) {
      const modelApproved = events.some(event => event.event_type === 'memory_model_reviewed' &&
        event.run_id === c.status().run_id && event.team_id === c.status().team_id && event.actor_id !== role.agent_id &&
        event.payload.agent_id === role.agent_id && event.payload.update_id === proposal.update_id &&
        event.payload.decision === 'approved' && event.payload.proposal_sha256 === proposalFingerprint(proposal));
      if (accepted && !modelApproved) continue;
      await c.reviewMemoryUpdate(role.agent_id, proposal.update_id, accepted ? 'approved' : 'rejected', 'human',
        accepted ? '人类接受最终交付物；经验已通过独立模型审核。' : '人类拒绝交付；本次待审成功经验不进入长期记忆。');
      if (accepted) saved++;
    }
  }
  return saved;
}

/** A final rejection is evidence, not a reason to auto-approve templated memories. */
export async function learnRejection(c: PhaseTwoRuntime, connection: LearningConnection): Promise<void> {
  if (!await humanDecision(c, false)) return;
  const source = (await c.eventLog.read(c.status().run_id)).filter(event =>
    event.event_type === 'run_failed' && event.actor_id === 'human').at(-1);
  if (!source) return;
  const tasks = await c.tasks.list();
  for (const role of c.status().roles) {
    const task = tasks.filter(item => item.owner_id === role.agent_id && ['completed', 'failed', 'cancelled'].includes(item.state)).at(-1);
    if (!task) continue;
    await new ModelTaskExperienceLearner({ complete: connection.complete }, connection.model).learn(c, {
      agentId: role.agent_id, taskId: task.task_id, taskType: '人类验收失败', outcomeEventId: source.event_id,
    }, { reviewer: memoryReviewer });
  }
}
