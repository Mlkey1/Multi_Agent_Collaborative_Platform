import { createDefaultGateway } from "./gateway/pi-gateway.js";

function usage(): never {
  console.error("Usage: npm run cli -- run <team-id> <scenario-id> <objective> | resume <run-id> | status <run-id>");
  process.exit(2);
}

const [command, first, second, ...rest] = process.argv.slice(2);
const gateway = createDefaultGateway();

if (command === "run" && first && second && rest.length > 0) {
  const record = await gateway.run(first, second, rest.join(" "));
  console.log(JSON.stringify(record, null, 2));
} else if (command === "resume" && first) {
  console.log(JSON.stringify(await gateway.resume(first), null, 2));
} else if (command === "status" && first) {
  console.log(JSON.stringify(await gateway.status(first), null, 2));
} else {
  usage();
}
