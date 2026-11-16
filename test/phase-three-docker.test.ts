import { strict as assert } from "node:assert";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DockerSandbox } from "../src/isolation/docker-sandbox.js";
import { WorkspaceManager } from "../src/isolation/workspace-manager.js";
import { PinnedPiAdapter } from "../src/pi_adapter/pi-adapter.js";
import { PhaseOneRuntime } from "../src/runtime/phase-one-runtime.js";
import { PhaseTwoRuntime } from "../src/collaboration/phase-two-runtime.js";

const dockerOptions = { skip: process.env.MACS_DOCKER_TEST !== "1" };
const image = process.env.MACS_DOCKER_IMAGE ?? "macs-sandbox:phase3";

test("Docker enforces non-root, private mount, read-only root, resource quotas, and network denial", dockerOptions, async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-docker-policy-"));
  const workspaces = new WorkspaceManager(root, "run-docker");
  const foreignPath = await workspaces.write("reviewer", "work/secret.txt", "private");
  const sandbox = new DockerSandbox(workspaces, image);
  const script = `
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    assert.equal(process.getuid(), 1000);
    assert.throws(() => fs.writeFileSync('/root-probe.txt', 'no'));
    assert.throws(() => fs.readFileSync(${JSON.stringify(foreignPath)}));
    assert.throws(() => fs.readFileSync('/workspace/../reviewer/work/secret.txt'));
    assert.equal(fs.readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim(), '536870912');
    assert.equal(fs.readFileSync('/sys/fs/cgroup/pids.max', 'utf8').trim(), '64');
    assert.equal(fs.readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim(), '100000 100000');
    assert.equal(process.env.DEEPSEEK_API_KEY, undefined);
    fs.writeFileSync('/workspace/work/ok.txt', 'private-write-ok');
    const socket = require('node:net').createConnection({ host: '1.1.1.1', port: 80 });
    socket.on('connect', () => process.exit(2));
    socket.on('error', () => console.log('all-container-controls-passed'));
    socket.setTimeout(1500, () => process.exit(3));
  `;
  const result = await sandbox.execute({ agentId: "builder", command: "node", args: ["-e", script], timeoutMs: 10000, maxOutputBytes: 4096 });
  assert.equal(result.status, "completed", JSON.stringify(result));
  assert.match(result.stdout, /all-container-controls-passed/);
  assert.equal(await readFile(join(root, "workspaces/run-docker/builder/work/ok.txt"), "utf8"), "private-write-ok");
});

test("Docker timeout kills descendant processes and bounds Unicode output", dockerOptions, async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-docker-timeout-"));
  const workspaces = new WorkspaceManager(root, "run-docker");
  const sandbox = new DockerSandbox(workspaces, image);
  const timedOut = await sandbox.execute({ agentId: "builder", command: "node", args: ["-e", "require('child_process').spawn('node',['-e',`setTimeout(()=>require('fs').writeFileSync('/workspace/work/leak.txt','leaked'),2500)`]);setInterval(()=>{},1000)"], timeoutMs: 1000, maxOutputBytes: 100 });
  assert.equal(timedOut.status, "timed_out", JSON.stringify(timedOut));
  const wait = await sandbox.execute({ agentId: "builder", command: "node", args: ["-e", "setTimeout(()=>{if(require('fs').existsSync('/workspace/work/leak.txt')) process.exit(2)},3000)"], timeoutMs: 6000, maxOutputBytes: 100 });
  assert.equal(wait.status, "completed", "descendant must be killed with its container");
  const output = await sandbox.execute({ agentId: "builder", command: "node", args: ["-e", "process.stdout.write('中'.repeat(1000))"], timeoutMs: 5000, maxOutputBytes: 100 });
  assert.equal(output.status, "completed");
  assert.ok(Buffer.byteLength(output.stdout + output.stderr) <= 100);
});

test("Git runs inside the private Docker workspace and commit requires exact human approval", dockerOptions, async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-docker-git-"));
  const runtime = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, "pi")));
  const record = await runtime.createRun({ team_id: "team-git", scenario_id: "generic", objective: "version an artifact", roles: [{ agent_id: "builder", role: "Builder", prompt: "Build", capabilities: ["file", "code", "git", "artifacts"] }] });
  try {
    const collaboration = await PhaseTwoRuntime.open(root, record.run_id);
    const tools = collaboration.openTools({ sandbox: "docker", dockerImage: image });
    const init = await tools.call({ agentId: "builder", toolName: "code_execute", input: { command: "git", args: ["init"] } });
    assert.equal(init.status, "ok", JSON.stringify(init));
    await tools.call({ agentId: "builder", toolName: "file_write", input: { path: "work/report.md", content: "# Ready" } });
    assert.equal((await tools.call({ agentId: "builder", toolName: "git_status", input: {} })).status, "ok");
    const staged = await tools.call({ agentId: "builder", toolName: "code_execute", input: { command: "git", args: ["-c", "safe.directory=/workspace/work", "add", "report.md"] } });
    assert.equal((staged.output as { status: string }).status, "completed", JSON.stringify(staged));
    const request = await tools.call({ agentId: "builder", toolName: "git_commit", input: { message: "test: add report" } });
    assert.equal(request.status, "approval_required");
    await collaboration.resolveApproval(request.approvalId!, "approved", "human");
    const commit = await tools.call({ agentId: "builder", toolName: "git_commit", input: { message: "test: add report" }, approvalId: request.approvalId });
    assert.equal(commit.status, "ok", JSON.stringify(commit));
    assert.match((commit.output as { stdout: string }).stdout, /add report/);
    assert.equal((await tools.call({ agentId: "builder", toolName: "git_diff", input: {} })).status, "ok");
  } finally {
    await runtime.close(record);
  }
});
