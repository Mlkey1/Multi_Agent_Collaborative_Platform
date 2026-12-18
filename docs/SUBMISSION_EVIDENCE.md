# Final submission evidence

The [Mid-Test report](MAIE5221_Report/REPORT.md) covers the two recorded workflows. The integrated application is on [main](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/main).

- [Repository and commit verification](MAIE5221_Report/01_REPOSITORY.md) includes two pre-integration Git history screenshots and representative code changes.
- [System architecture](MAIE5221_Report/02_ARCHITECTURE.md) describes routing, human decisions, memory and isolation at the December code snapshot.
- [Performance report](MAIE5221_Report/03_PERFORMANCE.md) separates required-stage completion, human acceptance and independent evaluation.
- [Run evidence](MAIE5221_Report/EVIDENCE.txt) lists identifiers, elapsed times and artifact digests. The [Web exports](../evaluation/) include six summaries and two matching detailed financial records.

The screenshots identify Git authors. Course membership and the mapping between different author names require separate confirmation.

## Presentation outline

1. Problem, course boundaries and supported backbone.
2. Architecture and actual autonomous task graph.
3. Live example: model creates tasks, asks a human, delegates to a specialist, shares an artifact and requests a correction.
4. Real private Docker execution and evidence of isolation.
5. Reviewed memory from a previous accepted/failed task reused on a later task.
6. Mid-Test results, failure modes and limits of the comparison.
7. Team contributions, repository history and reproducibility.

## Local implementation validation

The implementation is covered by automated recovery, memory, provider, Git push contract, collaboration, file-export and evaluation tests. `npm test` and `npm run typecheck` are the commands to regenerate current validation results. On 2026-11-22 a separate real Docker smoke check executed four Python standard-library tests successfully, verified UID 1000 and a read-only root, saved a real output file and confirmed a second agent could not see the first agent's file. This is an isolation check, not official course-task performance or a real remote GitHub push.
