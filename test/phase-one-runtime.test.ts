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
  await gateway.close(record);
});
