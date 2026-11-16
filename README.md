# Evolutionary Multi-Agent Collaboration System

Phase 0 froze the system boundary, internal contracts, provider policy, sandbox baseline, memory model, scenario continuity rule, metrics, and threat register. Phase 1 now provides the pinned Pi adapter, deterministic fake provider, recoverable run state, event log, and CLI smoke-tested runtime skeleton.

- [Phase 0 design freeze](docs/PHASE_0_DESIGN.md)
- [Phase 0 threat and limitation register](docs/PHASE_0_THREAT_MODEL.md)
- [Phase 0 acceptance record](docs/PHASE_0_ACCEPTANCE.md)
- [Chinese design copy](docs/PHASE_0_DESIGN_zh.md)
- [Chinese threat-model copy](docs/PHASE_0_THREAT_MODEL_zh.md)
- [Chinese acceptance copy](docs/PHASE_0_ACCEPTANCE_zh.md)
- [Phase 1 runtime skeleton](docs/PHASE_1_RUNTIME.md)
- [Phase 1 runtime skeleton (Chinese)](docs/PHASE_1_RUNTIME_zh.md)
- [Phase 2 collaboration core](docs/PHASE_2_COLLABORATION.md)
- [Phase 2 collaboration core (Chinese)](docs/PHASE_2_COLLABORATION_zh.md)
- [Phase 3 tools and isolation](docs/PHASE_3_TOOLS_ISOLATION.md)
- [Phase 3 tools and isolation (Chinese)](docs/PHASE_3_TOOLS_ISOLATION_zh.md)
- [Provider configuration](docs/PROVIDER_CONFIGURATION.md)
- [Course Mid-Test scenarios](Mid_Test/README.md)

Pi is pinned to @earendil-works/pi-coding-agent@1.5.2 in package-lock.json. The CLI enters through `src/gateway/pi-gateway.ts`; runtime wiring is loaded by `src/config/runtime-config.ts`. No API key is stored in this repository.
