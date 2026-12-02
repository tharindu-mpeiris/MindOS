"""The transaction boundary a use case runs in."""

from __future__ import annotations

from typing import Protocol


class UnitOfWork(Protocol):
    """Groups every change a use case makes into one atomic commit.

    Repositories created in the same scope share the unit of work, so a handler that
    changes two aggregates either saves both or neither.
    """

    async def commit(self) -> None:
        """Persist every pending change, then publish the aggregates' domain events."""
        ...

    async def rollback(self) -> None:
        """Discard every pending change."""
        ...


class HandlerScope(Protocol):
    """What a handler factory receives when the mediator builds a handler.

    One scope exists per mediator call, so every repository in a use case shares one unit
    of work. Concrete scopes add whatever their adapters need (an ORM session, for
    example); the application layer only relies on this much.
    """

    @property
    def unit_of_work(self) -> UnitOfWork:
        """The transaction for this call."""
        ...
