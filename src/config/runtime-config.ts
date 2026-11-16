import { resolve } from "node:path";
import type { RoleDefinition } from "../domain/contracts.js";

export const PROVIDER_KINDS = ["fake", "deepseek", "hkgai"] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export interface RuntimeConfig {
  rootDir: string;
  piRoot: string;
  provider: ProviderKind;
  model: string;
}

/** The generic roles used by the phase-one CLI smoke path. Scenario mapping comes later. */
export const DEFAULT_ROLES: RoleDefinition[] = [
  { agent_id: "coordinator", role: "Coordinator", prompt: "Coordinate the run.", capabilities: ["planning", "delegation"] },
  { agent_id: "researcher", role: "Researcher", prompt: "Gather evidence.", capabilities: ["research", "file"] },
  { agent_id: "builder", role: "Builder", prompt: "Build the requested artifact.", capabilities: ["code", "file", "artifacts"] },
  { agent_id: "reviewer", role: "Reviewer", prompt: "Review outputs and acceptance criteria.", capabilities: ["qa", "review", "file", "artifacts"] },
];

/**
 * Load only runtime wiring. Secrets are intentionally not part of this object;
 * provider implementations will read them at the point of an authenticated call.
 */
export function loadRuntimeConfig(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
): RuntimeConfig {
  const rootDir = resolve(env.MACS_ROOT ?? resolve(cwd, ".local"));
  const piRoot = resolve(env.MACS_PI_ROOT ?? resolve(rootDir, "runs", "pi"));
  const provider = env.MACS_PROVIDER ?? "fake";
  if (!PROVIDER_KINDS.includes(provider as ProviderKind)) {
    throw new Error(`Unsupported provider '${provider}'. Allowed providers: ${PROVIDER_KINDS.join(", ")}`);
  }
  return {
    rootDir,
    piRoot,
    provider: provider as ProviderKind,
    model: env.MACS_MODEL ?? "fake-model",
  };
}
