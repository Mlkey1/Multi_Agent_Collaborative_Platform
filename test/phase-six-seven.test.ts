import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { loadScenarioSet } from "../src/scenarios/scenario-loader.js";
import { MidTestRunner } from "../src/scenarios/scenario-runner.js";
import { DeterministicFakeProvider } from "../src/providers/fake-provider.js";
import { freezeConfig, loadFinalTestSet, verifyFrozenConfig } from "../src/final-test/final-test.js";

test("phase six loads all configured Mid-Test scenarios and preserves task continuity", async () => {
  const scenarios = await loadScenarioSet(join(process.cwd(), "Mid_Test"));
  assert.equal(scenarios.length, 3);
  assert.deepEqual(scenarios.map((scenario) => scenario.roles.length), [4, 4, 4]);
  const root = await mkdtemp(join(tmpdir(), "macs-phase6-"));
  const result = await new MidTestRunner(root, new DeterministicFakeProvider(), "fake-model").runScenario(scenarios[0]);
  assert.equal(result.task_runs.length, 2);
  const continuity = JSON.parse(await (await import("node:fs/promises")).readFile(join(root, "teams", result.team_id, "continuity.json"), "utf8")) as unknown[];
  assert.equal(continuity.length, 2);
});

test("phase seven validates a generic dataset and freezes configuration", async () => {
  const root = await mkdtemp(join(tmpdir(), "macs-phase7-"));
  const dataset = join(root, "set.json");
  await writeFile(dataset, JSON.stringify({ version: "2026-11-16", cases: [{ id: "closed-case", name: "Closed case", roles: [{ agent_id: "lead", role: "Lead", prompt: "Coordinate.", capabilities: ["delegation", "file", "artifacts"] }], tasks: [{ id: "one", title: "One", prompt: "First." }, { id: "two", title: "Two", prompt: "Second." }] }] }));
  const loaded = await loadFinalTestSet(dataset);
  assert.equal(loaded.cases[0].id, "closed-case");
  const freezePath = join(root, "final-test", "config-freeze.json");
  await freezeConfig(freezePath, { provider: "fake", model: "fake-model", dataset_version: loaded.version });
  await verifyFrozenConfig(freezePath, { provider: "fake", model: "fake-model", dataset_version: loaded.version });
  await assert.rejects(() => verifyFrozenConfig(freezePath, { provider: "hkgai", model: "different", dataset_version: loaded.version }));
});
