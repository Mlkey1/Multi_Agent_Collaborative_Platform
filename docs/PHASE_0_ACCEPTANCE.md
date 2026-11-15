# Phase 0 Acceptance Record

Date: 2026-11-15  
Workspace: `C:\learning\2026fall\nlp\finalproject`

## Completed in this phase

- [x] Scope and system boundary documented.
- [x] Pi adapter boundary defined; business modules are prohibited from direct Pi imports.
- [x] DeepSeek/HKGAI-only provider policy recorded; OpenAI/Anthropic fallback excluded.
- [x] CLI command and resume model selected.
- [x] Docker-per-agent sandbox baseline and Windows limitation recorded.
- [x] JSONL memory/evolution model and review gate selected.
- [x] Stable team/agent identity rule for Task 1 → Task 2 selected.
- [x] Event, message, task-state, tool-policy, artifact, and metric contracts documented.
- [x] All three Mid-Test scenarios mapped as configuration, including the explicit HTML-slide exception.
- [x] Threat, safety, reliability, and non-goal register created.
- [x] Phase 1 entry gate written.

## Verification performed

| Check | Result |
|---|---|
| Plan and course specification read | Pass |
| Mid-Test README and all nine scenario inputs read | Pass |
| Local Node runtime | `v24.15.0` detected |
| Docker CLI | `29.8.0` detected; Docker config emitted an access warning, so container isolation is not yet validated |
| Pi package/version | Not installed and not resolvable from the current offline registry path; intentionally left as the Phase 1 entry gate |
| Git repository | Initialized on `main` for the Phase 0 commit |

## Open decisions requiring the requester

1. **Pi dependency pin:** approve resolving the current `@mariozechner/pi-coding-agent` package from the course-approved source when registry access is available, then pinning the exact version and integrity hash in Phase 1. If the course supplies a different Pi distribution/version, provide that identifier.
2. **Provider for contract tests:** until course credentials arrive, use a deterministic local fake provider with the DeepSeek/HKGAI internal contract; no external model calls are made in Phase 0.
3. **HTML exception:** confirm that the securities Task 2's required browser slides may be emitted as UTF-8 `.html` while all other document outputs remain `.md`/`.txt`.

Once the first item is answered or the course package is supplied, this record is complete and Phase 1 can start. No API key or provider call is needed to close Phase 0.

