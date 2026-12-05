from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class AgentContext:
    """Run-scoped identity passed into agent tools and middleware."""

    user_id: int
