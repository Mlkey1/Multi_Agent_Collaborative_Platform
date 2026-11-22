# Evaluation and reproducibility

## Prerequisites

1. Install dependencies with `npm ci --include=dev`.
2. Configure a genuine DeepSeek or HKGAI model with tool-calling support. Web model configuration is in-memory; CLI commands use exported environment variables instead. Do not use `fake` for performance claims.
3. Build/start Docker when cases need code or Git: `docker build -t macs-sandbox:phase3 -f sandbox/Dockerfile .`.
4. Enable the required action tools in the Web global tool settings. The CLI benchmark reads the same settings under `MACS_ROOT`. Collaboration tools are built in for team runs.
5. Use a fresh root for independent experiments. Reusing a batch preserves its accepted memory intentionally.

## Dataset format

See [`../examples/evaluation-dataset.json`](../examples/evaluation-dataset.json). It is an example configuration, not the official course test set or a results file.

```json
{
  "name": "Official evaluation set",
  "cases": [{
    "id": "case-001",
    "objective": "The actual task supplied by the evaluator",
    "acceptance_criteria": ["An independently checkable requirement"],
    "memory": "enabled",
    "plan_feedback": "Optional exact response authorized by the dataset author",
    "file_assertions": [{
      "agent": "builder",
      "path": "work/report.md",
      "includes": ["Required literal text"],
      "excludes": ["Forbidden literal text"]
    }]
  }]
}
```

`memory` defaults to `enabled`. File assertions are optional and check literal text, not arbitrary executable evaluator code. Use the expected owner's real agent ID. Every file assertion checks existence even without text conditions. Do not store API keys in dataset files. JSON here is a configuration format; deliverable documents remain `.md`/`.txt`.

## Run and resume

In the team page, select the intended team and import the dataset in **测试集评估 / Dataset evaluation**. Runs stop at human/tool gates and remain accessible from each case button. Read and handle the normal feedback/approval UI, then select **继续评估批次 / Resume evaluation batch**. Existing runs keep their role snapshots; future cases in the same batch use the batch's original roles. Restore original tool settings before resuming a batch. Only one local benchmark/operator should modify a batch at a time.

Equivalent CLI:

```bash
source ./env.local.sh
npm run cli -- benchmark examples/evaluation-dataset.json
# After handling actual human approvals, resume using the returned batch UUID:
npm run cli -- benchmark examples/evaluation-dataset.json BATCH_UUID
# Independently evaluate one completed run:
npm run cli -- evaluate RUN_UUID
```

The CLI uses default specialist roles. The UI uses the selected saved team's roles. Never substitute scripted approval for a real operator's decision on a critical tool call or final acceptance. A configured `plan_feedback` is submitted at most once; further questions need an actual answer.

## Output and interpretation

`<root>/evaluations/<batch>/` contains the dataset snapshot, `summary.json` and `report.md`. Each case retains `events.jsonl`, `metrics.json`, `report.md`, `evaluation.json` and `evaluation.md` under its run directory. The UI supports actual file downloads, per-run independent evaluations and a compact batch summary. The full formal batch report remains `report.md` in the batch directory.

Report three distinct facts:

- **Workflow completion:** required task states marked completed. This is operational completion, not a quality claim.
- **Goal/quality completion:** independent criteria and deterministic file assertions pass. Missing or unavailable verification is `unverified` and never passes.
- **Human acceptance:** the operator actually accepted the final version. It is not implied by a model verdict.

Final output time ends at the last `final_output_generated` event. Acceptance time ends when the output is accepted. Human wait and per-task timing are reported separately. Failed cases without final output have no output-generation duration; elapsed failure time remains available in each run.

## Memory comparison

Use matched baseline and learning cases, the same roles, model and tool settings, and multiple repeats. Disabled runs perform neither retrieval nor learning. Enabled runs share reviewed experience only with the same batch's enabled team. Human acceptance of earlier cases releases reviewed success lessons; rejections/failures can contribute reviewed failure lessons. Read the `memory_retrieved`, `memory_update_proposed`, `memory_model_reviewed` and `memory_update_reviewed` events to explain changes. A stored lesson alone is not proof of improvement. Distinguish warm-up cases from measured held-out cases and report run ordering and sample size.

Include average/median output time, overall goal pass rate, subtask quality pass rates, all fatal failures and unverified cases, human wait, repeated errors, and example memory evolution. Avoid attributing differences from a single pair to memory; a stochastic model and service latency can explain them.

## Submission evidence still requiring real data

Supply the actual GitHub URL, genuine sustained commits by every teammate and unedited commit-history screenshots. The current workspace has no usable `.git` metadata, so repository history cannot be reconstructed here. Do not manufacture contributions or screenshots. Also supply the official dataset hash, genuine DeepSeek/HKGAI logs, approved real GitHub push evidence and the week-13 presentation. The implementation and example dataset do not replace those deliverables.
