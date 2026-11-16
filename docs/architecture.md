# Initial Architecture

## Scope

This repository starts with an offline, deterministic scaffold. It demonstrates the code boundaries for orchestration, agents, memory, workspaces, approval, and evaluation. It does not yet provide real LLM calls, internet access, code execution, persistent chat sessions, or a security-grade sandbox.

## Request flow

1. The CLI collects a human task and asks for confirmation before starting.
2. The coordinator creates two starter subtasks and assigns them to named specialists.
3. Each specialist runs independently through the Agent interface and records a short outcome in its own JSON file.
4. Each agent has a separate workspace directory under the configured data directory.
5. The coordinator combines the initial outputs and marks the task status.
6. The evaluator appends completion and elapsed-time data to a JSONL file.

## Module boundaries

- `Coordinator`: owns planning and delegation. The initial planner is deterministic; replace it with dynamic decomposition and role negotiation.
- `Agent`: defines the specialist execution interface and common memory bookkeeping.
- `JsonMemory`: stores one JSON file per agent. Retrieval is currently a simple count; add relevance search and explicit success/failure learning.
- `AgentWorkspace`: confines application file paths to a per-agent directory. This does not isolate processes or prevent escape through arbitrary code.
- `require_approval`: reusable guard for consequential tools. Connect it to a resumable human interaction flow before adding external write actions.
- `ChatProvider`: provider boundary. Implement DeepSeek or HKGAI after the course distributes approved API details.
- `evaluation`: records task-level success, subtask outcomes, and elapsed time.

## Isolation and safety roadmap

The initial workspace helper is a path boundary only. Before running agent-generated or untrusted code, move execution into per-agent OS/container sandboxes with restricted mounts, network policy, timeouts, and resource limits. Tools should receive narrow capabilities instead of unrestricted host access. Require a human approval step before destructive or externally visible actions such as deletion, code pushes, or messages.

## Evolution roadmap

For every run, store the agent, task, outcome, failure category, and a concise lesson. On future tasks, retrieve relevant records and include them in the agent context. Keep memory changes inspectable and evaluate whether they improve held-out task completion and execution time.

## Evaluation

The current evaluator writes JSONL records and a binary task completion indicator. For the final harness, define completion consistently at both subtask and overall-task levels, run a fixed development set, and report aggregate completion rate, elapsed time, failures, and memory changes. Preserve raw run records for analysis.
