"""Deterministic placeholder specialists for the first offline demo."""

from ..models import Subtask
from .base import Agent


class ResearchAgent(Agent):
    def run(self, subtask: Subtask) -> str:
        prior_runs = len(self.memory.load())
        result = (
            f"Research placeholder for: {subtask.title}. "
            "No internet search is connected yet."
        )
        if prior_runs:
            result += f" This agent has {prior_runs} prior memory record(s)."
        self.remember(subtask, result, "completed")
        return result


class SynthesisAgent(Agent):
    def run(self, subtask: Subtask) -> str:
        result = (
            f"Draft placeholder for: {subtask.title}. "
            "Replace this with synthesis over delegated agent results."
        )
        self.remember(subtask, result, "completed")
        return result
