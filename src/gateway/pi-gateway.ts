import { PinnedPiAdapter } from "../pi_adapter/pi-adapter.js";
import type { CreateRunInput, RoleDefinition, RunRecord } from "../domain/contracts.js";
import { PhaseOneRuntime } from "../runtime/phase-one-runtime.js";
import { loadRuntimeConfig, DEFAULT_ROLES, type RuntimeConfig } from "../config/runtime-config.js";
import { PhaseTwoRuntime } from "../collaboration/phase-two-runtime.js";
import type { LlmProvider } from "../providers/provider.js";
import type { LlmRequest, LlmResponse } from "../providers/provider.js";
import { createConfiguredProvider } from "../providers/provider-factory.js";

/** Project-owned gateway boundary for CLI and future UI transports. */
export class PiGateway {
  public constructor(
    private readonly runtime: PhaseOneRuntime,
    private readonly roles: RoleDefinition[] = DEFAULT_ROLES,
    public readonly provider?: LlmProvider,
  ) {}

  public async run(teamId: string, scenarioId: string, objective: string, roles: RoleDefinition[] = this.roles): Promise<RunRecord> {
    const input: CreateRunInput = {
      team_id: teamId,
      scenario_id: scenarioId,
      objective,
      roles,
    };
    return this.runtime.createRun(input);
  }

  public resume(runId: string): Promise<RunRecord> {
    return this.runtime.resumeRun(runId);
  }

  public status(runId: string): ReturnType<PhaseOneRuntime["status"]> {
    return this.runtime.status(runId);
  }

  public close(record: RunRecord): Promise<void> {
    return this.runtime.close(record);
  }

  public openCollaboration(runId: string): Promise<PhaseTwoRuntime> {
    return PhaseTwoRuntime.open(this.runtimeRoot, runId);
  }

  public complete(request: LlmRequest): Promise<LlmResponse> {
    if (!this.provider) throw new Error("no LLM provider is configured for this Gateway");
    return this.provider.complete(request);
  }

  private get runtimeRoot(): string {
    return this.runtime.rootDirectory;
  }
}

export function createDefaultGateway(config: RuntimeConfig = loadRuntimeConfig()): PiGateway {
  const runtime = new PhaseOneRuntime(config.rootDir, new PinnedPiAdapter(config.piRoot));
  return new PiGateway(runtime, DEFAULT_ROLES, createConfiguredProvider(config));
}
