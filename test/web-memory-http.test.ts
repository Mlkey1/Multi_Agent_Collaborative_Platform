import { WorkspaceManager } from '../src/isolation/workspace-manager.js';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { rootFor } from './helpers/task-experience-fixtures.js';

test('local Web page and chat API use the migrated memory modules and retain the memory-view contract', { timeout: 25_000 }, async t => {
  const root = await rootFor(t);
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/web/server.ts'], {
    cwd: process.cwd(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, MACS_ROOT: root, MACS_PI_ROOT: join(root, 'runs', 'pi'), MACS_PROVIDER: 'fake', MACS_MODEL: 'fake-model', PORT: String(port),
      HKGAI_API_KEY: '', DEEPSEEK_API_KEY: '' },
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) { const closed = once(child, 'exit'); child.kill(); await closed; }
  });
  await new Promise<void>((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error('Local Web server did not start: ' + log)), 10_000);
    child.stdout!.on('data', data => { log = (log + String(data)).slice(-2_000); if (log.includes('本地操作台：')) { clearTimeout(timer); resolve(); } });
    child.stderr!.on('data', data => { log = (log + String(data)).slice(-2_000); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', () => { clearTimeout(timer); reject(new Error('Local Web server exited before ready: ' + log)); });
  });
  const base = 'http://127.0.0.1:' + port;
  const page = await fetch(base, { signal: AbortSignal.timeout(5_000) });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /保存已审核的历史经验/);
  const token = html.match(/name="workspace-token" content="([^"]+)"/)?.[1];
  assert.ok(token);
  async function api(path: string, body?: unknown) {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-workspace-token': token!, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) });
    const data = await response.json() as Record<string, any>;
    assert.equal(response.status, 200, JSON.stringify(data));
    return data;
  }
  for (const asset of ['/vendor/marked.js', '/vendor/purify.js']) assert.equal((await fetch(base + asset)).status, 200);
  const chat = await api('/api/chat', { team: 'direct-chat', agent: 'builder', messages: [{ role: 'user', content: 'Explain CSV encoding.' }] });
  assert.equal(chat.state, 'completed');
  const memory = await api('/api/runs/' + chat.run_id + '/memory?agent=builder');
  assert.equal(memory.experiences.length, 1);
  assert.equal(memory.proposals[0].state, 'approved');
  assert.equal(memory.proposals[0].reviewed_by, 'memory-reviewer');
  const displayed = await api('/api/memory?team=direct-chat&agent=builder');
  assert.equal(displayed.experiences[0].experience_id, memory.experiences[0].experience_id);
  assert.equal((await api('/api/memory/sync', {})).count, 0);
  assert.equal((await api('/api/memory?team=direct-chat&agent=builder')).experiences.length, 1);
  const workspace=new WorkspaceManager(root,chat.run_id);
  await workspace.write('builder','investment_proposal.md','# Actual proposal');
  const files=await api(`/api/runs/${chat.run_id}/files`);
  assert.ok(Array.isArray(files)&&files.some((f:{path:string})=>f.path==='investment_proposal.md'));
  const file=await api(`/api/runs/${chat.run_id}/files?agent=builder&path=investment_proposal.md`);
  assert.equal(file.content,'# Actual proposal');assert.equal(file.filename,'investment_proposal.md');
  assert.equal((await api(`/api/runs/${chat.run_id}/evaluation`,{})).status,'unverified');
  const detail=await api(`/api/runs/${chat.run_id}`);assert.equal(detail.metrics.task_completion_rate,100);assert.equal(detail.evaluation.status,'unverified');assert.equal(detail.activity.status,'completed');
  assert.equal(await api('/api/chat/activity?team=direct-chat&agent=builder'),null);
  const greeting=await api('/api/chat',{team:'direct-chat',agent:'coordinator',messages:[{role:'user',content:'hello'}]});
  assert.equal(greeting.content,'Hello! How can I help you?');assert.equal(greeting.tools.length,0);assert.equal(greeting.state,'completed');
  const batch=await api('/api/evaluations',{dataset:{name:'HTTP infrastructure fixture',cases:[{id:'one',objective:'Produce a short report',acceptance_criteria:['A report exists'],plan_feedback:'Proceed with the plan.'}]}});
  assert.equal(batch.cases[0].state,'paused');
  assert.equal((await api('/api/evaluations')).length,1);
  const runId=batch.cases[0].run_id;
  const team=await api(`/api/runs/${runId}`);assert.ok(team.tasks.some((t:{kind?:string})=>t.kind==='execution'));
  const approval=team.approvals.find((a:{state:string;action:string})=>a.state==='pending'&&a.action==='accept_output');assert.ok(approval);
  await api(`/api/runs/${runId}/approve`,{id:approval.approval_id,decision:'approved'});
  const resumed=await api('/api/evaluations',{batch_id:batch.batch_id});assert.equal(resumed.complete,true);assert.equal(resumed.cases[0].evaluation.status,'unverified');

});
