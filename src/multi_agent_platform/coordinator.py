"""Initial sequential coordinator; dynamic planning is a later milestone."""

from pathlib import Path
from uuid import uuid4

from .agents import ResearchAgent, SynthesisAgent
from .models import Subtask, Task, utc_now_iso


class Coordinator:
    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        self.agents = {
            "researcher": ResearchAgent("researcher", data_dir),
            "synthesizer": SynthesisAgent("synthesizer", data_dir),
        }

    def plan(self, goal: str) -> Task:
        task_id = str(uuid4())
        return Task(
            task_id=task_id,
            goal=goal,
            subtasks=[
                Subtask(task_id, f"Gather relevant information for: {goal}", "researcher"),
                Subtask(task_id, f"Prepare a concise response to: {goal}", "synthesizer"),
            ],
        )

    def execute(self, task: Task) -> Task:
        results: list[str] = []
        task.status = "running"
        for subtask in task.subtasks:
            agent = self.agents[subtask.assigned_agent]
            try:
                subtask.result = agent.run(subtask)
                subtask.status = "completed"
                results.append(f"{subtask.assigned_agent}: {subtask.result}")
            except Exception as exc:
                subtask.status = "failed"
                subtask.error = str(exc)
                task.status = "failed"
                task.metadata["finished_at"] = utc_now_iso()
                return task
        task.final_output = "\n".join(results)
        task.status = "completed"
        task.metadata["finished_at"] = utc_now_iso()
        return task
