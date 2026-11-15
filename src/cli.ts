import { resolve } from "node:path";
import { PinnedPiAdapter } from "./pi_adapter/pi-adapter.js";
import { PhaseOneRuntime } from "./runtime/phase-one-runtime.js";
import type { RoleDefinition } from "./domain/contracts.js";

const roles: RoleDefinition[] = [
  { agent_id: "coordinator", role: "Coordinator", prompt: "Coordinate the run.", capabilities: ["planning", "delegation"] },
  { agent_id: "researcher", role: "Researcher", prompt: "Gather evidence.", capabilities: ["research"] },
  { agent_id: "builder", role: "Builder", prompt: "Build the requested artifact.", capabilities: ["code", "artifacts"] },
  { agent_id: "reviewer", role: "Reviewer", prompt: "Review outputs and acceptance criteria.", capabilities: ["qa", "review"] },
];

function usage(): never {
  console.error("Usage: npm run cli -- run <team-id> <scenario-id> <objective> | resume <run-id> | status <run-id>");
  process.exit(2);
}

const [command, first, second, ...rest] = process.argv.slice(2);
const root = resolve(process.env.MACS_ROOT ?? process.cwd());
const runtime = new PhaseOneRuntime(root, new PinnedPiAdapter(resolve(root, "runs", "pi")));

if (command === "run" && first && second && rest.length > 0) {
  const record = await runtime.createRun({ team_id: first, scenario_id: second, objective: rest.join(" "), roles });
  console.log(JSON.stringify(record, null, 2));
} else if (command === "resume" && first) {
  console.log(JSON.stringify(await runtime.resumeRun(first), null, 2));
} else if (command === "status" && first) {
  console.log(JSON.stringify(await runtime.status(first), null, 2));
} else {
  usage();
}
