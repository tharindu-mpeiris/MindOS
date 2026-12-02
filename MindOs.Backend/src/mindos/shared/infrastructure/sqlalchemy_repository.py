"""The one repository implementation every module reuses."""

from __future__ import annotations

from typing import Any, ClassVar

from sqlalchemy import ColumnElement, select
from sqlalchemy.ext.asyncio import AsyncSession


class SqlAlchemyRepository[TAggregate, TId]:
    """Implements :class:`~mindos.shared.application.Repository` for any mapped aggregate.

    A module repository is a subclass that sets :attr:`aggregate_type` and adds only the
    lookups its use cases need, usually as one-line calls to :meth:`_first` or
    :meth:`_all`::

        class SqlUserRepository(SqlAlchemyRepository[User, UUID]):
            aggregate_type = User

            async def find_by_email(self, email: str) -> User | None:
                return await self._first(users.c.email == email)

    Type Args:
        TAggregate: The mapped aggregate root.
        TId: Its identifier type.
    """

    aggregate_type: ClassVar[type[Any]]

    def __init__(self, session: AsyncSession) -> None:
        """Bind to the call's session.

        Args:
            session: Shared with the unit of work, so changes commit together.
        """
        self._session = session

    async def get(self, id: TId) -> TAggregate | None:  # noqa: A002
        """Load an aggregate by primary key, using the session's identity map first."""
        found: TAggregate | None = await self._session.get(self.aggregate_type, id)
        return found

    async def add(self, aggregate: TAggregate) -> None:
        """Track a new aggregate for insertion on commit."""
        self._session.add(aggregate)

    async def remove(self, aggregate: TAggregate) -> None:
        """Mark an aggregate for deletion on commit."""
        await self._session.delete(aggregate)

    async def _first(self, *criteria: ColumnElement[bool]) -> TAggregate | None:
        """Return the first aggregate matching every criterion, or ``None``.

        Args:
            *criteria: SQLAlchemy boolean expressions, combined with AND.
        """
        statement = select(self.aggregate_type).where(*criteria).limit(1)
        found: TAggregate | None = (await self._session.scalars(statement)).first()
        return found

    async def _all(self, *criteria: ColumnElement[bool], limit: int = 500) -> list[TAggregate]:
        """Return aggregates matching every criterion.

        Args:
            *criteria: SQLAlchemy boolean expressions, combined with AND.
            limit: Hard upper bound, so no lookup is ever unbounded.
        """
        statement = select(self.aggregate_type).where(*criteria).limit(limit)
        return list((await self._session.scalars(statement)).all())
