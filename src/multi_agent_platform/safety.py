"""Human-in-the-loop confirmation helpers."""


class ApprovalRequired(RuntimeError):
    """Raised when a consequential action has not been approved."""


def require_approval(action: str, *, approved: bool = False) -> None:
    if not approved:
        raise ApprovalRequired(f"Human approval is required before: {action}")
