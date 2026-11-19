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
});
