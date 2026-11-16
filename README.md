# Multi Agent Collaborative Platform

A minimal Python scaffold for a human-in-the-loop multi-agent collaboration project. The first version runs offline with deterministic placeholder agents; model and external-tool integrations can be added once course API credentials and exact API details are available.

## Current scaffold

- A coordinator creates and delegates a small workflow to specialist agents.
- Each agent writes task experience to its own JSON memory file.
- Each agent receives a separate workspace directory.
- An approval gate is available for actions requiring human confirmation.
- Evaluation records task completion and elapsed time as JSONL.
- The CLI works without API keys or third-party packages.

This is a development scaffold, not a secure operating-system sandbox. The workspace boundary is an application-level file path boundary only. Do not run untrusted code in this version.

## Requirements

- Python 3.11+
- No third-party packages for the offline demo

## Run

From the repository root:

```bash
python -m pip install -e .
multi-agent-platform
```

Or without installing:

```bash
PYTHONPATH=src python -m multi_agent_platform
```

Enter a task when prompted. The current agents return clearly labeled placeholder output and do not call a real LLM or the internet.

## Configuration

Copy `.env.example` to `.env` for local configuration. Keep API keys out of Git. The default provider is `mock`. Provider adapters are intentionally left behind a protocol until the team receives the approved DeepSeek or HKGAI API details. OpenAI and Anthropic APIs are outside the project specification.

## Project layout

```text
src/multi_agent_platform/
  agents/          Agent interface and placeholder specialists
  cli.py           Minimal human-facing CLI
  coordinator.py   Initial delegation flow
  evaluation.py    Completion/time JSONL records
  memory.py        Per-agent local JSON memory
  models.py        Shared task data structures
  providers.py     LLM provider interface
  safety.py        Human approval gate
  sandbox.py       Per-agent workspace path boundary
docs/               Architecture and implementation roadmap
evaluation/         Small development task set
```

## Next implementation steps

1. Replace the placeholder planner with LLM-backed task decomposition using the approved API.
2. Add direct and group conversation state, role negotiation, and dynamic delegation.
3. Implement the approved provider adapter and record model/token usage where available.
4. Add scoped search, file, code execution, and GitHub tools. Require approval before consequential actions.
5. Strengthen isolation with OS/container-level sandboxes and explicit resource limits.
6. Use the released evaluation set to report completion rate, execution time, failure modes, and memory changes.

See [docs/architecture.md](docs/architecture.md) for component boundaries and the initial roadmap.
