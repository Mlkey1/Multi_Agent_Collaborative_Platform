import { createDefaultGateway } from "./gateway/pi-gateway.js";
import { chat } from "./chat.js";
import { loadRuntimeConfig } from "./config/runtime-config.js";
import { createConfiguredProvider } from "./providers/provider-factory.js";
import type { ToolName } from "./tools/tool-registry.js";
import { readFile } from "node:fs/promises";

function usage(): never {
  console.error("Usage: npm run cli -- chat | run <team-id> <scenario-id> <objective> | resume <run-id> | status <run-id> | complete <run-id> [note] | report <run-id> | approve <run-id> <approval-id> <approved|rejected> [note] | tool <run-id> <agent-id> <tool> <json-input|@input.json> [approval-id]");
  process.exit(2);
}

const [command, first, second, third, ...rest] = process.argv.slice(2);
if (command === "chat") {
  const config = loadRuntimeConfig();
  // Empty model lets each provider use its configured default.
  await chat(createConfiguredProvider(config), config.model === "fake-model" ? "" : config.model);
  process.exit(0);
}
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
} else if (command === "tool" && first && second && third && rest.length > 0) {
  const collaboration = await gateway.openCollaboration(first);
  const rawInput = rest[0].startsWith("@") ? await readFile(rest[0].slice(1), "utf8") : rest[0];
  const input = JSON.parse(rawInput.replace(/^\uFEFF/, "")) as Record<string, unknown>;
  const result = await collaboration.openTools().call({ agentId: second, toolName: third as ToolName, input, approvalId: rest[1] });
  console.log(JSON.stringify(result, null, 2));
} else {
  usage();
}
