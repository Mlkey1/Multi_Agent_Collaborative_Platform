import type { RuntimeConfig } from "../config/runtime-config.js";
import type { LlmProvider } from "./provider.js";
import { DeterministicFakeProvider } from "./fake-provider.js";
import { createDeepSeekProvider, createHkgaiProvider } from "./http-provider.js";

export function createConfiguredProvider(config: RuntimeConfig, env: NodeJS.ProcessEnv = process.env): LlmProvider {
  switch (config.provider) {
    case "fake": return new DeterministicFakeProvider();
    case "deepseek": return createDeepSeekProvider(env, config.model === "fake-model" ? undefined : config.model);
    case "hkgai": return createHkgaiProvider(env, config.model === "fake-model" ? undefined : config.model);
    default: throw new Error(`Unsupported provider: ${String(config.provider)}`);
  }
}
