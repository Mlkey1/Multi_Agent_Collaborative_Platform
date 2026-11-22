# Final submission evidence

Status: implementation and test infrastructure are available. Official performance results and team-history evidence have not been supplied in this workspace.

## Repository and contributions

- GitHub repository URL: not yet supplied.
- Team members and their roles: fill from the actual team roster.
- Significant commits by each member throughout the semester: verify against the actual repository.
- Commit-history screenshots: attach genuine captures; no screenshots have been generated or substituted here.
- Suggested read-only evidence commands in the actual checkout: `git log --all --date=short --format='%h %ad %an %s'` and `git shortlog -sne --all`.

## Architecture

Use [FINAL_ARCHITECTURE.md](FINAL_ARCHITECTURE.md) as the current consolidated design. The phase documents retain historical context. Explain actual routing, role negotiation, graph scheduling, human gates, workspace boundaries, explicit artifact exchange, memory distillation/review and evaluation limits.

## Formal performance report structure

1. Official test-set version/hash and source; real provider/model; hardware, Docker image and tool settings; time of execution.
2. Number of cases/subtasks; operational completion versus independently verified quality; human acceptance; failed/unverified cases.
3. Total/average/median output-generation time, acceptance time and human wait. Reference raw batch reports.
4. Per-case results and failure modes with actual event/tool evidence.
5. Memory evolution: concrete reviewed lessons, when retrieved later, matched baseline comparison, repeat counts and limitations.
6. Reproduction commands and locations of raw artifacts, approvals and logs.

No numerical course performance is claimed by this template. Populate it from the official dataset runs, not fake-provider or unit-test results.

## Presentation outline

1. Problem, course boundaries and supported backbone.
2. Architecture and actual autonomous task graph.
3. Live example: model creates tasks, asks a human, delegates to a specialist, shares an artifact and requests a correction.
4. Real private Docker execution and evidence of isolation.
5. Reviewed memory from a previous accepted/failed task reused on a later task.
6. Official evaluation results, baseline comparison, failure modes and limitations.
7. Team contributions, repository history and reproducibility.

## Local implementation validation

The implementation is covered by automated recovery, memory, provider, Git push contract, collaboration, file-export and evaluation tests. `npm test` and `npm run typecheck` are the commands to regenerate current validation results. On 2026-11-22 a separate real Docker smoke check executed four Python standard-library tests successfully, verified UID 1000 and a read-only root, saved a real output file and confirmed a second agent could not see the first agent's file. This is an isolation check, not official course-task performance or a real remote GitHub push.
