import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { DeterministicFakeProvider } from "../src/providers/fake-provider.js";
import { PinnedPiAdapter } from "../src/pi_adapter/pi-adapter.js";
import { PhaseOneRuntime } from "../src/runtime/phase-one-runtime.js";
import { createDefaultGateway } from "../src/gateway/pi-gateway.js";
import { loadRuntimeConfig } from "../src/config/runtime-config.js";
import { PhaseTwoRuntime } from "../src/collaboration/phase-two-runtime.js";
import { createConfiguredProvider } from "../src/providers/provider-factory.js";

const roles = [
  { agent_id: "lead", role: "Technical Lead", prompt: "Lead.", capabilities: ["planning"] },
  { agent_id: "dev", role: "Developer", prompt: "Build.", capabilities: ["code"] },
];

test("fake provider is deterministic and provider-neutral", async () => {
  const provider = new DeterministicFakeProvider();
  const first = await provider.complete({ model: "fake-model", messages: [{ role: "user", content: "hello" }] });
  const second = await provider.complete({ model: "fake-model", messages: [{ role: "user", content: "hello" }] });
  assert.deepEqual(first, second);
  assert.equal(first.provider, "fake");
});

test("runtime creates role sessions, persists state, and resumes the same run", async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-phase1-"));
  const runtime = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, "pi")));
  const record = await runtime.createRun({ team_id: "team-1", scenario_id: "scenario-1", objective: "test objective", roles });
  assert.equal(record.state, "running");
  assert.equal(record.sessions.length, 2);
  const stateText = await readFile(join(root, "runs", record.run_id, "state.json"), "utf8");
  assert.match(stateText, /team-1/);
  const statusBefore = await runtime.status(record.run_id);
  assert.equal(statusBefore.event_count, 3);
  const resumed = await runtime.resumeRun(record.run_id);
  assert.equal(resumed.run_id, record.run_id);
  assert.equal(resumed.sessions.length, 2);
  const statusAfter = await runtime.status(record.run_id);
  assert.equal(statusAfter.event_count, 6);
  await runtime.close(resumed);
});

test("runtime config rejects forbidden or unknown provider names", () => {
  assert.throws(
    () => loadRuntimeConfig({ MACS_PROVIDER: "openai" }, "C:\\workspace"),
    /Unsupported provider 'openai'/,
  );
  assert.throws(
    () => loadRuntimeConfig({ MACS_PROVIDER: "anthropic" }, "C:\\workspace"),
    /Unsupported provider 'anthropic'/,
  );
});

test("gateway owns the CLI boundary and uses configured roots", async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-phase1-gateway-"));
  const config = loadRuntimeConfig({ MACS_ROOT: root, MACS_PROVIDER: "fake" }, root);
  const gateway = createDefaultGateway(config);
  const record = await gateway.run("team-gateway", "scenario-1", "gateway smoke test");
  assert.equal(record.team_id, "team-gateway");
  assert.equal((await gateway.status(record.run_id)).event_count, 5);
  const completion = await gateway.complete({ model: "fake-model", messages: [{ role: "user", content: "provider wiring" }] });
  assert.equal(completion.provider, "fake");
  assert.equal((await gateway.openCollaboration(record.run_id)).status().run_id, record.run_id);
  await gateway.close(record);
});

test("provider factory keeps fake local and refuses missing live credentials", () => {
  const fake = createConfiguredProvider({ rootDir: "C:\\workspace", piRoot: "C:\\workspace\\pi", provider: "fake", model: "fake-model" }, {});
  assert.equal(fake.name, "fake");
  assert.throws(() => createConfiguredProvider({ rootDir: "C:\\workspace", piRoot: "C:\\workspace\\pi", provider: "deepseek", model: "deepseek-chat" }, {}), /DEEPSEEK_API_KEY/);
  assert.throws(() => createConfiguredProvider({ rootDir: "C:\\workspace", piRoot: "C:\\workspace\\pi", provider: "hkgai", model: "hkgai-model" }, {}), /HKGAI_API_KEY/);
  const hkgai = createConfiguredProvider({ rootDir: "C:\\workspace", piRoot: "C:\\workspace\\pi", provider: "hkgai", model: "hkgai-model" }, { HKGAI_API_KEY: "test-key" });
  assert.equal(hkgai.name, "hkgai");
});

test("phase two routes direct and group messages through a persisted bus", async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-phase2-message-"));
  const runtime = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, "pi")));
  const record = await runtime.createRun({ team_id: "team-2", scenario_id: "scenario-1", objective: "collaborate", roles: [
    { agent_id: "coordinator", role: "Coordinator", prompt: "Coordinate.", capabilities: ["delegation", "planning"] },
    { agent_id: "researcher", role: "Researcher", prompt: "Research.", capabilities: ["research"] },
  ] });
  const collaboration = await PhaseTwoRuntime.open(root, record.run_id);
  await collaboration.sendMessage({ message_type: "direct_message", sender_id: "coordinator", recipient_id: "researcher", content: "Please investigate." });
  await collaboration.sendMessage({ message_type: "group_message", sender_id: "researcher", group_id: "team", content: "I accepted the task." });
  assert.equal((await collaboration.messages.direct("researcher")).length, 1);
  assert.equal((await collaboration.messages.group("team")).length, 1);
  await runtime.close(record);
});

test("phase two delegates dependent tasks and schedules fixed test messages", async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-phase2-task-"));
  const runtime = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, "pi")));
  const record = await runtime.createRun({ team_id: "team-2", scenario_id: "scenario-1", objective: "build", roles: [
    { agent_id: "coordinator", role: "Coordinator", prompt: "Coordinate.", capabilities: ["delegation", "planning"] },
    { agent_id: "builder", role: "Builder", prompt: "Build.", capabilities: ["code"] },
    { agent_id: "reviewer", role: "Reviewer", prompt: "Review.", capabilities: ["qa"] },
  ] });
  const collaboration = await PhaseTwoRuntime.open(root, record.run_id);
  const build = await collaboration.delegate({ requester_id: "coordinator", title: "Build artifact", description: "Create it", required_capabilities: ["code"] });
  const review = await collaboration.createTask({ title: "Review artifact", description: "Check it", dependencies: [build.task_id], owner_id: "reviewer" }, "coordinator");
  assert.equal((await collaboration.tasks.ready()).map((task) => task.task_id).includes(build.task_id), true);
  await collaboration.runReady(async (task) => {
    await collaboration.sendMessage({ message_type: "direct_message", sender_id: task.owner_id ?? "scheduler", recipient_id: "coordinator", task_id: task.task_id, content: `Completed ${task.title}` });
  });
  assert.equal((await collaboration.tasks.get(build.task_id)).state, "completed");
  assert.equal((await collaboration.tasks.get(review.task_id)).state, "completed");
  await runtime.close(record);
});

test("phase two pauses for HITL approval and resumes only after approval", async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-phase2-hitl-"));
  const runtime = new PhaseOneRuntime(root, new PinnedPiAdapter(join(root, "pi")));
  const record = await runtime.createRun({ team_id: "team-2", scenario_id: "scenario-1", objective: "publish", roles: [
    { agent_id: "coordinator", role: "Coordinator", prompt: "Coordinate.", capabilities: ["delegation"] },
    { agent_id: "builder", role: "Builder", prompt: "Build.", capabilities: ["code"] },
  ] });
  const collaboration = await PhaseTwoRuntime.open(root, record.run_id);
  const task = await collaboration.createTask({ title: "Publish", description: "Publish externally", owner_id: "builder" }, "coordinator");
  const approval = await collaboration.requestApproval({ task_id: task.task_id, requester_id: "builder", action: "external_publish", reason: "The artifact is ready." });
  assert.equal(collaboration.status().state, "paused");
  assert.equal((await collaboration.tasks.get(task.task_id)).state, "awaiting_human");
  await collaboration.resolveApproval(approval.approval_id, "approved", "human", "Approved for release");
  assert.equal(collaboration.status().state, "running");
  assert.equal((await collaboration.tasks.get(task.task_id)).state, "queued");
  await runtime.close(record);
});
