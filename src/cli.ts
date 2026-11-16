import { createDefaultGateway } from "./gateway/pi-gateway.js";
import type { ToolName } from "./tools/tool-registry.js";
import { readFile } from "node:fs/promises";
import { loadScenarioSet } from "./scenarios/scenario-loader.js";
import { MidTestRunner } from "./scenarios/scenario-runner.js";
import { collectPerformanceBaseline, freezeConfig, loadFinalTestSet, runFinalTestSet, replayRun } from "./final-test/final-test.js";

function usage(): never {
  console.error("Usage: npm run cli -- run <team-id> <scenario-id> <objective> | mid-test <scenario-root> | final-test <dataset.json> | freeze-config <path> <json|@file> | baseline <run-id>... | replay <run-id> | resume <run-id> | status <run-id> | complete <run-id> [note] | report <run-id> | approve <run-id> <approval-id> <approved|rejected> [note] | tool <run-id> <agent-id> <tool> <json-input|@input.json> [approval-id]");
  process.exit(2);
}

const [command, first, second, third, ...rest] = process.argv.slice(2);
const gateway = createDefaultGateway();

if (command === "run" && first && second && third) {
  const record = await gateway.run(first, second, [third, ...rest].join(" "));
  console.log(JSON.stringify(record, null, 2));
} else if (command === "resume" && first) {
  console.log(JSON.stringify(await gateway.resume(first), null, 2));
} else if (command === "status" && first) {
  console.log(JSON.stringify(await gateway.status(first), null, 2));
} else if (command === "complete" && first) {
  const collaboration = await gateway.openCollaboration(first);
  console.log(JSON.stringify(await collaboration.completeRun("human", rest.join(" ") || undefined), null, 2));
} else if (command === "report" && first) {
  const collaboration = await gateway.openCollaboration(first);
  console.log(JSON.stringify(await collaboration.generateReport(), null, 2));
} else if (command === "approve" && first && second && (third === "approved" || third === "rejected")) {
  const collaboration = await gateway.openCollaboration(first);
  console.log(JSON.stringify(await collaboration.resolveApproval(second, third, "human", rest.join(" ") || undefined), null, 2));
} else if (command === "mid-test" && first) {
  const scenarios = await loadScenarioSet(first);
  console.log(JSON.stringify(await new MidTestRunner((await import("./config/runtime-config.js")).loadRuntimeConfig().rootDir, gateway.provider!, (await import("./config/runtime-config.js")).loadRuntimeConfig().model).runSet(scenarios), null, 2));
} else if (command === "final-test" && first) {
  const config = (await import("./config/runtime-config.js")).loadRuntimeConfig();
  console.log(JSON.stringify(await runFinalTestSet(config.rootDir, await loadFinalTestSet(first), gateway.provider!, config.model), null, 2));
} else if (command === "replay" && first) {
  const config = (await import("./config/runtime-config.js")).loadRuntimeConfig();
  console.log(JSON.stringify(await replayRun(config.rootDir, first), null, 2));
} else if (command === "freeze-config" && first && second) {
  const raw = second.startsWith("@") ? await readFile(second.slice(1), "utf8") : second;
  console.log(JSON.stringify(await freezeConfig(first, JSON.parse(raw.replace(/^\uFEFF/, "")) as Record<string, unknown>), null, 2));
} else if (command === "baseline" && first) {
  const config = (await import("./config/runtime-config.js")).loadRuntimeConfig();
  console.log(JSON.stringify(await collectPerformanceBaseline(config.rootDir, [first, second, third, ...rest].filter((value): value is string => Boolean(value))), null, 2));
} else if (command === "tool" && first && second && third && rest.length > 0) {
  const collaboration = await gateway.openCollaboration(first);
  const rawInput = rest[0].startsWith("@") ? await readFile(rest[0].slice(1), "utf8") : rest[0];
  const input = JSON.parse(rawInput.replace(/^\uFEFF/, "")) as Record<string, unknown>;
  const result = await collaboration.openTools().call({ agentId: second, toolName: third as ToolName, input, approvalId: rest[1] });
  console.log(JSON.stringify(result, null, 2));
} else {
  usage();
}
