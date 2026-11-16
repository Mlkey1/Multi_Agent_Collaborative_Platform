# Evolutionary Multi-Agent Collaboration System

Phase 0 froze the system boundary, internal contracts, provider policy, sandbox baseline, memory model, scenario continuity rule, metrics, and threat register. Phases 1–5 now provide the recoverable Pi runtime, collaboration state machine, role-scoped tools and isolation, reviewed agent memory, and an event-sourced Harness with reports.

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
- [Phase 4 memory and evolution](docs/PHASE_4_MEMORY.md)
- [Phase 4 memory and evolution (Chinese)](docs/PHASE_4_MEMORY_zh.md)
- [Phase 5 Harness and reports](docs/PHASE_5_HARNESS.md)
- [Phase 5 Harness and reports (Chinese)](docs/PHASE_5_HARNESS_zh.md)
- [Course Mid-Test scenarios](Mid_Test/README.md)
- [Phase 6 and 7 acceptance record](docs/PHASE_6_7_ACCEPTANCE.md)
- [Final closed Test Set report template](docs/FINAL_TEST_REPORT_TEMPLATE.md)

Pi is pinned to @earendil-works/pi-coding-agent@1.5.2 in package-lock.json. The CLI enters through `src/gateway/pi-gateway.ts`; runtime wiring is loaded by `src/config/runtime-config.ts`. No API key is stored in this repository.

The regression entry points are `npm.cmd run cli -- mid-test Mid_Test` and `npm.cmd run cli -- final-test <dataset.json>`. The latter accepts a versioned, configuration-driven dataset; `freeze-config`, `baseline`, and `replay` preserve the final-test evidence boundary.
