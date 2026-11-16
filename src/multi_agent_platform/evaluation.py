"""Append-only task-level evaluation records in JSON Lines format."""

import json
from pathlib import Path
from typing import Any

from .models import Task


def record_result(task: Task, elapsed_seconds: float, output_path: Path) -> None:
    completed = task.status == "completed" and all(
        subtask.status == "completed" for subtask in task.subtasks
    )
    row: dict[str, Any] = {
        "task_id": task.task_id,
        "goal": task.goal,
        "status": task.status,
        "task_completion_rate": 1.0 if completed else 0.0,
        "completed_subtasks": sum(s.status == "completed" for s in task.subtasks),
        "total_subtasks": len(task.subtasks),
        "elapsed_seconds": round(elapsed_seconds, 3),
        "subtasks": [
            {
                "title": s.title,
                "agent": s.assigned_agent,
                "status": s.status,
                "error": s.error,
            }
            for s in task.subtasks
        ],
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(row, ensure_ascii=False) + "\n")
