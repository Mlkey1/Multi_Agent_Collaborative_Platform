import { mkdir, mkdtemp, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { PinnedPiAdapter } from "../src/pi_adapter/pi-adapter.js";
import { PhaseOneRuntime } from "../src/runtime/phase-one-runtime.js";
import { PhaseTwoRuntime } from "../src/collaboration/phase-two-runtime.js";
import { assertSafeSearchQuery } from "../src/tools/web-search.js";

async function openTools() {
  const root = await mkdtemp(join(tmpdir(), "macs-phase3-tools-"));
  const runtime = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, "pi")));
  const record = await runtime.createRun({
    team_id: "team-3",
    scenario_id: "scenario-1",
    objective: "exercise tools",
    roles: [
      { agent_id: "coordinator", role: "Coordinator", prompt: "Coordinate.", capabilities: ["delegation"] },
      { agent_id: "builder", role: "Builder", prompt: "Build.", capabilities: ["file", "code", "artifacts"] },
      { agent_id: "reviewer", role: "Reviewer", prompt: "Review.", capabilities: ["qa", "artifacts"] },
      { agent_id: "auditor", role: "Auditor", prompt: "Audit.", capabilities: ["artifacts"] },
    ],
  });
  const collaboration = await PhaseTwoRuntime.open(root, record.run_id);
  return { root, runtime, record, collaboration, tools: collaboration.openTools({ sandbox: "host", allowHtml: true }) };
}

test("tool registry enforces role capabilities and workspace traversal protection", async () => {
  const { root, runtime, record, collaboration, tools } = await openTools();
  const denied = await tools.call({ agentId: "reviewer", toolName: "code_execute", input: { command: process.execPath } });
  assert.equal(denied.status, "denied");
  const written = await tools.call({ agentId: "builder", toolName: "file_write", input: { path: "work/hello.txt", content: "hello" } });
  assert.equal(written.status, "ok");
  const read = await tools.call({ agentId: "builder", toolName: "file_read", input: { path: "work/hello.txt" } });
  assert.equal(read.output, "hello");
  const traversal = await tools.call({ agentId: "builder", toolName: "file_read", input: { path: "../outside.txt" } });
  assert.equal(traversal.status, "failed");
  assert.match(traversal.error ?? "", /escapes/);
  const foreign = join(root, "foreign-private");
  await mkdir(foreign);
  await symlink(foreign, join(root, "workspaces", record.run_id, "builder", "work", "escape"), "junction");
  const linked = await tools.call({ agentId: "builder", toolName: "file_read", input: { path: "work/escape/secret.txt" } });
  assert.equal(linked.status, "failed");
  assert.match(linked.error ?? "", /symlink/);
  const invalid = await tools.call({ agentId: "builder", toolName: "code_execute", input: { command: "node", timeout_ms: NaN } });
  assert.equal(invalid.status, "failed");
  const events = await collaboration.eventLog.read(record.run_id);
  const calls = events.filter((event) => event.event_type === "tool_called");
  for (const call of calls) assert.ok(events.some((event) => event.event_type === "tool_result" && event.trace_id === call.trace_id));
  await runtime.close(record);
});

test("web search rejects secrets and local paths before network access", async () => {
  assert.throws(() => assertSafeSearchQuery("api_key=sk-test-secret-value"), /secret/);
  assert.throws(() => assertSafeSearchQuery("review C:\\Users\\private\\notes.txt"), /secret or local path/);
  assert.throws(() => assertSafeSearchQuery("inspect /etc/passwd"), /secret or local path/);
});

test("artifact exchange allows text artifacts and rejects binary office formats", async () => {
  const { runtime, record, tools } = await openTools();
  await tools.call({ agentId: "builder", toolName: "file_write", input: { path: "output/report.md", content: "# Report\nready" } });
  const published = await tools.call({ agentId: "builder", toolName: "artifact_publish", input: { path: "output/report.md", shared_with: ["reviewer"] } });
  assert.equal(published.status, "ok");
  const artifact = published.output as { artifact_id: string };
  const read = await tools.call({ agentId: "reviewer", toolName: "artifact_read", input: { artifact_id: artifact.artifact_id } });
  assert.equal((read.output as { content: string }).content, "# Report\nready");
  const unauthorized = await tools.call({ agentId: "auditor", toolName: "artifact_read", input: { artifact_id: artifact.artifact_id } });
  assert.equal(unauthorized.status, "failed");
  assert.match(unauthorized.error ?? "", /not authorized/);
  const binaryWrite = await tools.call({ agentId: "builder", toolName: "file_write", input: { path: "output/report.pdf", content: "binary" } });
  assert.equal(binaryWrite.status, "failed");
  await tools.call({ agentId: "builder", toolName: "code_write", input: { path: "output/report.pdf", content: "binary" } });
  const rejected = await tools.call({ agentId: "builder", toolName: "artifact_publish", input: { path: "output/report.pdf" } });
  assert.equal(rejected.status, "failed");
  assert.match(rejected.error ?? "", /only \.md/);
  await tools.call({ agentId: "builder", toolName: "code_write", input: { path: "output/remote.html", content: '<script src="https://example.com/app.js"></script>' } });
  const remoteRejected = await tools.call({ agentId: "builder", toolName: "artifact_publish", input: { path: "output/remote.html" } });
  assert.equal(remoteRejected.status, "failed");
  assert.match(remoteRejected.error ?? "", /HTML must be static/);
  await runtime.close(record);
});

test("host-process sandbox enforces timeout and reports degraded isolation", async () => {
  const { runtime, record, tools } = await openTools();
  const result = await tools.call({
    agentId: "builder",
    toolName: "code_execute",
    input: { command: process.execPath, args: ["-e", "setTimeout(() => {}, 300)"], timeout_ms: 30 },
  });
  assert.equal(result.status, "failed");
  assert.equal((result.output as { status: string }).status, "timed_out");
  assert.equal((result.output as { isolation: string }).isolation, "degraded-host-process");
  const limited = await tools.call({
    agentId: "builder",
    toolName: "code_execute",
    input: { command: process.execPath, args: ["-e", "console.log('x'.repeat(1000))"], timeout_ms: 500, max_output_bytes: 100 },
  });
  assert.equal(limited.status, "ok");
  const limitedOutput = limited.output as { stdout: string; stderr: string };
  assert.ok(Buffer.byteLength(limitedOutput.stdout) + Buffer.byteLength(limitedOutput.stderr) <= 100);
  await runtime.close(record);
});

test("destructive tools pause for approval before deletion", async () => {
  const { runtime, record, collaboration, tools } = await openTools();
  await tools.call({ agentId: "builder", toolName: "file_write", input: { path: "temp/remove.txt", content: "remove" } });
  const request = await tools.call({ agentId: "builder", toolName: "file_delete", input: { path: "temp/remove.txt" } });
  assert.equal(request.status, "approval_required");
  assert.equal(collaboration.status().state, "paused");
  assert.equal((await runtime.resumeRun(record.run_id)).state, "paused");
  await assert.rejects(collaboration.resolveApproval(request.approvalId!, "approved", "builder"), /trusted human/);
  await collaboration.resolveApproval(request.approvalId!, "approved", "human", "approved for test");
  const changedTarget = await tools.call({ agentId: "builder", toolName: "file_delete", approvalId: request.approvalId, input: { path: "temp/other.txt" } });
  assert.equal(changedTarget.status, "approval_required");
  await collaboration.resolveApproval(changedTarget.approvalId!, "approved", "human", "approved target check");
  const deleted = await tools.call({ agentId: "builder", toolName: "file_delete", approvalId: request.approvalId, input: { path: "temp/remove.txt" } });
  assert.equal(deleted.status, "ok");
  assert.equal(collaboration.status().state, "running");
  await tools.call({ agentId: "builder", toolName: "file_write", input: { path: "temp/remove.txt", content: "remove" } });
  const replay = await tools.call({ agentId: "builder", toolName: "file_delete", approvalId: request.approvalId, input: { path: "temp/remove.txt" } });
  assert.equal(replay.status, "denied");
  assert.match(replay.error ?? "", /already been consumed/);
  await runtime.close(record);
});
