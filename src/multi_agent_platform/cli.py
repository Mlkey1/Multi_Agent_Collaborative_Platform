"""Minimal command-line interface for the offline scaffold."""

import os
from pathlib import Path
from time import perf_counter

from .coordinator import Coordinator
from .evaluation import record_result


def main() -> None:
    goal = input("What should the agent team do? ").strip()
    if not goal:
        print("Please provide a task.")
        return

    data_dir = Path(os.getenv("DATA_DIR", "data"))
    coordinator = Coordinator(data_dir)
    task = coordinator.plan(goal)

    print("\nPlanned work:")
    for subtask in task.subtasks:
        print(f"- {subtask.assigned_agent}: {subtask.title}")

    if input("\nStart this task? [y/N] ").strip().lower() != "y":
        print("Task cancelled before execution.")
        return

    started = perf_counter()
    task = coordinator.execute(task)
    elapsed = perf_counter() - started
    record_result(task, elapsed, data_dir / "evaluation" / "runs.jsonl")

    print(f"\nStatus: {task.status} ({elapsed:.2f}s)")
    print(task.final_output or "No final output was produced.")
    print(f"Evaluation record: {data_dir / 'evaluation' / 'runs.jsonl'}")
