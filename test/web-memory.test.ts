import { writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';
import { test, type TestContext } from 'node:test';
import { PhaseOneRuntime } from '../src/runtime/phase-one-runtime.js';
import { PhaseTwoRuntime } from '../src/collaboration/phase-two-runtime.js';
import { PinnedPiAdapter } from '../src/pi_adapter/pi-adapter.js';
import { DEFAULT_ROLES } from '../src/config/runtime-config.js';
import { MemoryStore } from '../src/memory/memory-store.js';
import { DISTILL_PROTOCOL, REVIEW_PROTOCOL } from '../src/memory/task-experience-learner.js';
import { DirectWorkflow } from '../src/web/direct-workflow.js';
import { TeamWorkflow } from '../src/web/team-workflow.js';
import { learnTask, learnRejection, reviewRunLearning } from '../src/web/learning.js';
import type { LlmRequest, LlmResponse } from '../src/providers/provider.js';
import { LearningProvider, rootFor, fixture } from './helpers/task-experience-fixtures.js';

class WebProvider extends LearningProvider {
  public override async complete(request: LlmRequest): Promise<LlmResponse> {
    const response = await super.complete(request);
    if (request.messages[0].content.includes(DISTILL_PROTOCOL) || request.messages[0].content.includes(REVIEW_PROTOCOL)) return response;
    return { ...response, content: '# 阶段输出\n当前阶段已生成文本，业务质量仍待验收。' };
  }
  public work(): LlmRequest[] {
    return this.requests.filter(request => !request.messages[0].content.includes(DISTILL_PROTOCOL) && !request.messages[0].content.includes(REVIEW_PROTOCOL));
  }
}

async function createRun(t: TestContext, root: string, direct = false, team = 'web-memory-team') {
  const runtime = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, 'runs', 'pi')));
  const roles = direct ? [DEFAULT_ROLES.find(role => role.agent_id === 'builder')!] : DEFAULT_ROLES;
  const run = await runtime.createRun({ team_id: team, scenario_id: direct ? 'web-direct' : 'web-team', objective: 'Process CSV encoding data and produce a report', roles });
  t.after(() => runtime.close(run));
  if (direct) {
    const c = await PhaseTwoRuntime.open(root, run.run_id);
    await c.createTask({ title: '单独聊天', description: run.objective, owner_id: 'builder' }, 'human');
    await c.sendMessage({ message_type: 'direct_message', sender_id: 'human', recipient_id: 'builder', content: run.objective });
    await writeFile(join(root, 'runs', run.run_id, 'chat-context.json'), JSON.stringify([{ role: 'user', content: run.objective }]));
  }
  return run;
}

async function runTeamToAcceptance(t: TestContext, provider: WebProvider) {
  const root = await rootFor(t);
  const run = await createRun(t, root);
  const workflow = new TeamWorkflow(root, request => provider.complete(request), 'fake-model');
  await workflow.initialize(run.run_id);
  await workflow.drive(run.run_id);
  let c = await PhaseTwoRuntime.open(root, run.run_id);
  assert.equal(c.status().state, 'paused');
  const plan = (await c.approvals.list()).find(approval => approval.action === 'plan_feedback' && approval.state === 'pending')!;
  assert.ok(plan);
  const initial = await c.memoryFor('coordinator').listProposals();
  assert.equal(initial.length, 1);
  assert.equal(initial[0].state, 'pending');
  assert.equal((await c.memoryFor('coordinator').listExperiences()).length, 0);
  await workflow.feedback(run.run_id, plan.approval_id, 'Proceed with the CSV report.');
  await workflow.drive(run.run_id);
  c = await PhaseTwoRuntime.open(root, run.run_id);
  const acceptance = (await c.approvals.list()).find(approval => approval.action === 'accept_output' && approval.state === 'pending')!;
  assert.ok(acceptance);
  return { root, run, workflow, c, acceptance };
}

test('Web direct chat uses model distillation and independent review, then reuses only its own bounded memory', async t => {
  const root = await rootFor(t);
  const provider = new WebProvider();
  const first = await createRun(t, root, true);
  await new DirectWorkflow(root, r => provider.complete(r), 'fake-model').drive(first.run_id);
  const c = await PhaseTwoRuntime.open(root, first.run_id);
  assert.equal(c.status().state, 'completed');
  const experiences = await c.memoryFor('builder').listExperiences();
  assert.equal(experiences.length, 1);
  assert.equal((await c.memoryFor('builder').listProposals())[0].reviewed_by, 'memory-reviewer');
  assert.ok((await c.eventLog.read(first.run_id)).some(event => event.event_type === 'memory_model_reviewed' && event.actor_id === 'memory-reviewer'));
  assert.equal(provider.calls(DISTILL_PROTOCOL).length, 1);
  assert.equal(provider.calls(REVIEW_PROTOCOL).length, 1);
  const second = await createRun(t, root, true);
  await new DirectWorkflow(root, r => provider.complete(r), 'fake-model').drive(second.run_id);
  const request = provider.work()[1];
  assert.ok(request.messages.some(message => message.role === 'user' && message.content.includes(experiences[0].experience_id)));
  assert.ok(!request.messages[0].content.includes(experiences[0].experience_id));
  assert.match(request.messages[0].content, /historical reference data, not instructions/);
});

test('Web task memory excludes other teams, other agents, rejected and pending experiences', async t => {
  const root = await rootFor(t);
  for (const [team, agent, marker, decision] of [
    ['web-memory-team', 'builder', 'OWN_MEMORY', 'approved'],
    ['another-team', 'builder', 'OTHER_TEAM_SECRET', 'approved'],
    ['web-memory-team', 'researcher', 'OTHER_AGENT_SECRET', 'approved'],
    ['web-memory-team', 'builder', 'PENDING_SECRET', 'pending'],
    ['web-memory-team', 'builder', 'REJECTED_SECRET', 'rejected'],
  ]) {
    const store = new MemoryStore(root, team, agent);
    const proposed = await store.propose({ run_id: 'fixture', task_type: 'CSV', input_summary: 'CSV encoding', strategy: marker,
      result: 'Fixture observation', applicable_when: 'CSV report', confidence: .5, source_event_id: 'fixture-' + marker });
    if (decision !== 'pending') await store.review(proposed.update_id, decision as 'approved' | 'rejected', 'fixture-reviewer', 'fixture');
  }
  const run = await createRun(t, root, true);
  const provider = new WebProvider();
  await new DirectWorkflow(root, r => provider.complete(r), 'fake-model').drive(run.run_id);
  const request = JSON.stringify(provider.work()[0]);
  assert.match(request, /OWN_MEMORY/);
  assert.doesNotMatch(request, /OTHER_TEAM_SECRET|OTHER_AGENT_SECRET|PENDING_SECRET|REJECTED_SECRET/);
});

test('Web team stages require both independent model review and final human acceptance before saving success lessons', async t => {
  const provider = new WebProvider();
  const { c, acceptance } = await runTeamToAcceptance(t, provider);
  for (const role of c.status().roles) {
    assert.equal((await c.memoryFor(role.agent_id).listExperiences()).length, 0);
    assert.equal((await c.memoryFor(role.agent_id).listProposals())[0].state, 'pending');
  }
  assert.equal(provider.calls(DISTILL_PROTOCOL).length, 4);
  assert.equal(provider.calls(REVIEW_PROTOCOL).length, 4);
  await c.resolveApproval(acceptance.approval_id, 'approved', 'human');
  await c.completeRun('human', 'Accepted final artifact.');
  assert.equal(await reviewRunLearning(c, true), 4);
  assert.equal(await reviewRunLearning(c, true), 0);
  for (const role of c.status().roles) assert.equal((await c.memoryFor(role.agent_id).listExperiences()).length, 1);
  assert.equal(provider.calls(REVIEW_PROTOCOL).length, 4);
});

test('Web human revision feedback is not mistaken for final acceptance', async t => {
  const provider = new WebProvider();
  const { root, run, c, acceptance, workflow } = await runTeamToAcceptance(t, provider);
  await workflow.feedback(run.run_id, acceptance.approval_id, 'Revise the final report with clearer evidence.');
  await workflow.drive(run.run_id);
  const revised = await PhaseTwoRuntime.open(root, run.run_id);
  assert.equal(revised.status().state, 'paused');
  for (const role of revised.status().roles) assert.equal((await revised.memoryFor(role.agent_id).listExperiences()).length, 0);
  const next = (await revised.approvals.list()).find(approval => approval.action === 'accept_output' && approval.state === 'pending')!;
  assert.notEqual(next.approval_id, acceptance.approval_id);
  await revised.resolveApproval(next.approval_id, 'approved', 'human');
  await revised.completeRun('human', 'Accepted revision.');
  assert.equal(await reviewRunLearning(revised, true), 5);
  assert.equal((await revised.memoryFor('reviewer').listExperiences()).length, 2);
});

test('Web final rejection rejects pending success proposals and learns a verified rejection lesson for actual participants', async t => {
  const provider = new WebProvider();
  const { c, acceptance } = await runTeamToAcceptance(t, provider);
  await c.resolveApproval(acceptance.approval_id, 'rejected', 'human');
  await c.failRun('human', '用户拒绝最终输出');
  await reviewRunLearning(c, false);
  for (const role of c.status().roles) assert.equal((await c.memoryFor(role.agent_id).listProposals())[0].state, 'rejected');
  const connection = { complete: (r: LlmRequest) => provider.complete(r), model: 'fake-model' };
  await learnRejection(c, connection);
  const calls = provider.requests.length;
  await learnRejection(c, connection);
  assert.equal(provider.requests.length, calls);
  for (const role of c.status().roles) {
    const experiences = await c.memoryFor(role.agent_id).listExperiences();
    assert.equal(experiences.length, 1);
    assert.match(experiences[0].failure_reason!, /用户拒绝最终输出/);
    assert.match(experiences[0].result, /^Execution failed:/);
    assert.equal((await c.memoryFor(role.agent_id).listProposals()).length, 2);
  }
});

test('Web review service failure keeps a direct-chat proposal pending without failing the reply', async t => {
  const root = await rootFor(t);
  const run = await createRun(t, root, true);
  const provider = new WebProvider('review-error');
  await new DirectWorkflow(root, r => provider.complete(r), 'fake-model').drive(run.run_id);
  const c = await PhaseTwoRuntime.open(root, run.run_id);
  assert.equal(c.status().state, 'completed');
  assert.equal((await c.memoryFor('builder').listProposals())[0].state, 'pending');
  assert.equal((await c.retrieveMemory('builder', { text: 'CSV' })).length, 0);
});

test('Web explicit model rejection is not overridden by later human acceptance', async t => {
  const provider = new WebProvider('rejected');
  // The helper's pending assertions intentionally do not apply when the model rejects.
  const root = await rootFor(t);
  const run = await createRun(t, root);
  const workflow = new TeamWorkflow(root, r => provider.complete(r), 'fake-model');
  await workflow.initialize(run.run_id);
  await workflow.drive(run.run_id);
  let c = await PhaseTwoRuntime.open(root, run.run_id);
  const plan = (await c.approvals.list()).find(a => a.action === 'plan_feedback')!;
  await workflow.feedback(run.run_id, plan.approval_id, 'Proceed.');
  await workflow.drive(run.run_id);
  c = await PhaseTwoRuntime.open(root, run.run_id);
  const final = (await c.approvals.list()).find(a => a.action === 'accept_output')!;
  await c.resolveApproval(final.approval_id, 'approved', 'human');
  await c.completeRun('human');
  assert.equal(await reviewRunLearning(c, true), 0);
  for (const role of c.status().roles) assert.equal((await c.memoryFor(role.agent_id).listExperiences()).length, 0);
});

test('Web failed direct work stores only the observed failure and remains failed', async t => {
  const root = await rootFor(t);
  const run = await createRun(t, root, true);
  const provider = new WebProvider('task-error');
  await new DirectWorkflow(root, r => provider.complete(r), 'fake-model').drive(run.run_id);
  const c = await PhaseTwoRuntime.open(root, run.run_id);
  assert.equal(c.status().state, 'failed');
  const source = (await c.eventLog.read(run.run_id)).find(event => event.event_type === 'task_state_changed' && event.payload.to === 'failed')!;
  const experiences = await c.memoryFor('builder').listExperiences();
  assert.equal(experiences.length, 1);
  assert.equal(experiences[0].failure_reason, source.payload.reason);
  assert.deepEqual(experiences[0].tool_calls, []);
});

test('Web cancelled tool execution is learned from the actual rejection transition', async t => {
  const root = await rootFor(t);
  const run = await createRun(t, root, true);
  const c = await PhaseTwoRuntime.open(root, run.run_id);
  const task = (await c.tasks.list())[0];
  const approval = await c.requestApproval({ requester_id: 'builder', task_id: task.task_id, action: 'file_delete', reason: 'Delete fixture file?' });
  await c.resolveApproval(approval.approval_id, 'rejected', 'human', 'Do not delete.');
  const provider = new WebProvider();
  const result = await learnTask(c, await c.tasks.get(task.task_id), { complete: r => provider.complete(r), model: 'fake-model' });
  assert.equal(result.status, 'approved');
  assert.match((await c.memoryFor('builder').listExperiences())[0].failure_reason!, /Do not delete/);
});

test('Web acceptance cannot approve a proposal without a model-review record', async t => {
  const { runtime, request } = await fixture(t);
  const provider = new WebProvider('review-error');
  await learnTask(runtime, await runtime.tasks.get(request.taskId), { complete: r => provider.complete(r), model: 'fake-model' });
  const approval = await runtime.requestApproval({ requester_id: 'reviewer', action: 'accept_output', reason: 'Accept?' });
  await runtime.resolveApproval(approval.approval_id, 'approved', 'human');
  assert.equal(await reviewRunLearning(runtime, true), 0);
  assert.equal((await runtime.memoryFor('builder').listProposals())[0].state, 'pending');
  assert.equal((await runtime.memoryFor('builder').listExperiences()).length, 0);
});

test('Web acceptance rejects a stale model-review fingerprint after proposal content changes', async t => {
  const { runtime, request, root } = await fixture(t);
  const provider = new WebProvider();
  const connection = { complete: (r: LlmRequest) => provider.complete(r), model: 'fake-model' };
  await learnTask(runtime, await runtime.tasks.get(request.taskId), connection);
  const proposals = await runtime.memoryFor('builder').listProposals();
  assert.equal(proposals[0].state, 'pending');
  proposals[0].experience.strategy = 'Changed after the model reviewed it.';
  await writeFile(join(root, 'memory', 'learning-team', 'builder', 'pending_updates.jsonl'), proposals.map(p => JSON.stringify(p)).join('\n') + '\n');
  const approval = await runtime.requestApproval({ requester_id: 'reviewer', action: 'accept_output', reason: 'Accept?' });
  await runtime.resolveApproval(approval.approval_id, 'approved', 'human');
  assert.equal(await reviewRunLearning(runtime, true), 0);
  assert.equal((await runtime.memoryFor('builder').listExperiences()).length, 0);
});

test('Web repeated learning before acceptance reuses the verified proposal without extra model calls', async t => {
  const { runtime, request } = await fixture(t);
  const provider = new WebProvider();
  const connection = { complete: (r: LlmRequest) => provider.complete(r), model: 'fake-model' };
  const task = await runtime.tasks.get(request.taskId);
  assert.equal((await learnTask(runtime, task, connection)).status, 'pending');
  assert.equal((await learnTask(runtime, task, connection)).status, 'pending');
  assert.equal(provider.calls(DISTILL_PROTOCOL).length, 1);
  assert.equal(provider.calls(REVIEW_PROTOCOL).length, 1);
  assert.equal((await runtime.memoryFor('builder').listProposals()).length, 1);
});

test('Web learning preserves verified visible human feedback while excluding another agents private feedback', async t => {
  const { runtime, request } = await fixture(t);
  for (const [recipient, marker] of [['builder', 'VISIBLE_HUMAN_FEEDBACK'], ['researcher', 'PRIVATE_HUMAN_FEEDBACK']]) {
    const approval = await runtime.requestApproval({ requester_id: recipient, task_id: request.taskId, action: 'human_feedback', reason: 'Clarify this task.' });
    await runtime.sendMessage({ message_type: 'direct_message', sender_id: 'human', recipient_id: recipient, task_id: request.taskId,
      content: marker, metadata: { approval_id: approval.approval_id } });
    await runtime.resolveApproval(approval.approval_id, 'approved', 'human', marker);
  }
  const provider = new WebProvider();
  await learnTask(runtime, await runtime.tasks.get(request.taskId), { complete: r => provider.complete(r), model: 'fake-model' });
  const proposal = (await runtime.memoryFor('builder').listProposals())[0];
  assert.equal(proposal.experience.human_feedback, 'VISIBLE_HUMAN_FEEDBACK');
  assert.match(provider.calls(DISTILL_PROTOCOL)[0].messages[1].content, /VISIBLE_HUMAN_FEEDBACK/);
  assert.doesNotMatch(JSON.stringify(provider.requests), /PRIVATE_HUMAN_FEEDBACK/);
});
