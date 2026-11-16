"""Application-level per-agent workspace path separation.

This is not an OS security sandbox and must not be used to execute untrusted code.
"""

from pathlib import Path


class AgentWorkspace:
    def __init__(self, root: Path, agent_id: str) -> None:
        self.root = (root / "workspaces" / agent_id).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def resolve(self, relative_path: str) -> Path:
        candidate = (self.root / relative_path).resolve()
        if candidate != self.root and self.root not in candidate.parents:
            raise ValueError("Workspace path escapes the agent's directory.")
        return candidate
