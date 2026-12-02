"""Domain events: facts about something that already happened inside an aggregate."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True, slots=True, kw_only=True)
class DomainEvent:
    """Base for every domain event.

    Events are immutable and named in the past tense (``AiSettingsChanged``). They carry
    identifiers rather than whole aggregates, and never secrets.

    Attributes:
        occurred_at: When the change happened, from the injected clock.
    """

    occurred_at: datetime

    @property
    def name(self) -> str:
        """The event's type name, used as its log and metric label."""
        return type(self).__name__
