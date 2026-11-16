"""Shared data models for tasks and agent results."""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class Subtask:
    task_id: str
    title: str
    assigned_agent: str
    status: str = "pending"
    result: str = ""
    error: str = ""


@dataclass
class Task:
    task_id: str
    goal: str
    created_at: str = field(default_factory=utc_now_iso)
    subtasks: list[Subtask] = field(default_factory=list)
    status: str = "pending"
    final_output: str = ""
    metadata: dict[str, Any] = field(default_factory=dict)
