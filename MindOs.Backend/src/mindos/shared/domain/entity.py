"""Identity and consistency boundaries shared by every module's domain model.

Domain classes stay plain Python: they are mapped to tables imperatively in each module's
infrastructure layer, so nothing here imports SQLAlchemy. That keeps the domain testable
with no database and means persistence never needs a second, mirrored class hierarchy.
"""

from __future__ import annotations

from typing import Any

from mindos.shared.domain.events import DomainEvent


class Entity[TId]:
    """Something with an identity that outlives changes to its attributes.

    Two entities are equal when they are the same type and have the same ``id``,
    whatever their other attributes hold.

    Attributes:
        id: The identity. Assigned at creation and never changed.
    """

    id: TId

    def __init__(self, id: TId) -> None:  # noqa: A002 - "id" is the domain term
        self.id = id

    def __eq__(self, other: object) -> bool:
        return type(other) is type(self) and other.id == self.id

    def __hash__(self) -> int:
        return hash((type(self), self.id))


class AggregateRoot[TId](Entity[TId]):
    """The entry point to a cluster of objects that must stay consistent together.

    Only aggregates are loaded and saved through repositories, and every state change goes
    through one of their methods, which is where invariants are enforced. An aggregate
    records domain events as it changes; the unit of work collects them after a successful
    commit.
    """

    def _raise(self, event: DomainEvent) -> None:
        """Record that something meaningful happened to this aggregate.

        Args:
            event: The event, published after the surrounding transaction commits.
        """
        self._pending_events().append(event)

    def pull_events(self) -> list[DomainEvent]:
        """Take every event recorded so far, leaving none behind.

        Returns:
            The events in the order they were raised.
        """
        events = list(self._pending_events())
        self._pending_events().clear()
        return events

    def _pending_events(self) -> list[DomainEvent]:
        # Created lazily: the ORM materialises aggregates without calling __init__,
        # so the list cannot be relied on to exist from the constructor.
        state: dict[str, Any] = self.__dict__
        events: list[DomainEvent] = state.setdefault("_events", [])
        return events
