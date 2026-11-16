"""LLM provider boundary. Implement only against the course-approved API."""

from typing import Protocol


class ChatProvider(Protocol):
    def complete(self, *, system_prompt: str, user_prompt: str) -> str:
        """Return one assistant response."""
        ...


def get_provider(name: str = "mock") -> ChatProvider:
    normalized = name.strip().lower()
    if normalized == "mock":
        return MockProvider()
    if normalized in {"deepseek", "hkgai"}:
        raise NotImplementedError(
            f"The {normalized} adapter is a placeholder. Add it after receiving "
            "the official course API endpoint and authentication details."
        )
    raise ValueError("LLM_PROVIDER must be one of: mock, deepseek, hkgai")


class MockProvider:
    def complete(self, *, system_prompt: str, user_prompt: str) -> str:
        return f"[offline placeholder] {user_prompt}"
