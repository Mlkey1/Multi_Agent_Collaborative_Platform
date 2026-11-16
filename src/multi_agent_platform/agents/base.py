"""Base agent interface and shared execution bookkeeping."""

from abc import ABC, abstractmethod
from pathlib import Path

from ..memory import JsonMemory
from ..models import Subtask, utc_now_iso
from ..sandbox import AgentWorkspace


class Agent(ABC):
    def __init__(self, agent_id: str, data_dir: Path) -> None:
        self.agent_id = agent_id
        self.memory = JsonMemory(data_dir, agent_id)
        self.workspace = AgentWorkspace(data_dir, agent_id)

    @abstractmethod
    def run(self, subtask: Subtask) -> str:
        """Execute one assigned subtask."""

    def remember(self, subtask: Subtask, result: str, status: str) -> None:
        self.memory.record({
            "task_id": subtask.task_id,
            "subtask": subtask.title,
            "status": status,
            "summary": result[:500],
            "recorded_at": utc_now_iso(),
        })
