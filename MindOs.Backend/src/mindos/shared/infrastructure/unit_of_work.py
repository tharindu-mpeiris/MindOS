"""SQLAlchemy implementation of the unit of work."""

from __future__ import annotations

import logging

from sqlalchemy.ext.asyncio import AsyncSession

from mindos.shared.domain import AggregateRoot, DomainEvent

_log = logging.getLogger("mindos.events")


class SqlAlchemyUnitOfWork:
    """Commits one session and then publishes the domain events its aggregates raised.

    Events go out only after a successful commit, so nothing ever reacts to a change that
    was rolled back. Today publishing means a structured log line (the audit trail).
    In-process subscribers can be added here without touching any handler.
    """

    def __init__(self, session: AsyncSession) -> None:
        """Wrap a session.

        Args:
            session: The session shared by this call's repositories.
        """
        self._session = session

    async def commit(self) -> None:
        """Flush and commit, then publish collected events."""
        events = self._collect_events()
        await self._session.commit()
        for event in events:
            # Event fields are identifiers and timestamps only, never secrets.
            _log.info("domain event", extra={"event": event.name, "payload": repr(event)})

    async def rollback(self) -> None:
        """Discard pending changes."""
        await self._session.rollback()

    def _collect_events(self) -> list[DomainEvent]:
        tracked = [*self._session.new, *self._session.identity_map.values()]
        events: list[DomainEvent] = []
        for instance in tracked:
            if isinstance(instance, AggregateRoot):
                events.extend(instance.pull_events())
        return events
