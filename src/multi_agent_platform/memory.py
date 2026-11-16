"""Simple per-agent JSON memory for the initial local prototype."""

import json
from pathlib import Path
from typing import Any


class JsonMemory:
    def __init__(self, root: Path, agent_id: str) -> None:
        self.path = root / "memory" / f"{agent_id}.json"
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if not self.path.exists():
            self.path.write_text("[]\n", encoding="utf-8")

    def load(self) -> list[dict[str, Any]]:
        try:
            value = json.loads(self.path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            return []
        return value if isinstance(value, list) else []

    def record(self, entry: dict[str, Any]) -> None:
        entries = self.load()
        entries.append(entry)
        self.path.write_text(
            json.dumps(entries, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
