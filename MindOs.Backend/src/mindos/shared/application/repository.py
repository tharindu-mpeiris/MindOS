"""The generic persistence port every aggregate repository extends."""

from __future__ import annotations

from typing import Protocol


class Repository[TAggregate, TId](Protocol):
    """Loads and stores one aggregate type as a whole.

    Module ports extend this with the few extra lookups their use cases need (by email, by
    room name), instead of re-declaring get/add/remove each time.

    Type Args:
        TAggregate: The aggregate root type.
        TId: Its identifier type.
    """

    async def get(self, id: TId) -> TAggregate | None:  # noqa: A002
        """Load an aggregate by identity.

        Args:
            id: The aggregate's identifier.

        Returns:
            The aggregate, or ``None`` if it doesn't exist.
        """
        ...

    async def add(self, aggregate: TAggregate) -> None:
        """Track a new aggregate. It is inserted when the unit of work commits.

        Args:
            aggregate: The aggregate to persist.
        """
        ...

    async def remove(self, aggregate: TAggregate) -> None:
        """Delete an aggregate when the unit of work commits.

        Args:
            aggregate: The aggregate to delete.
        """
        ...
