"""Database plumbing shared by every module: metadata, mapping registry, engine and scope.

Domain classes are mapped *imperatively*: each module's ``infrastructure/models.py``
declares tables and maps its plain domain classes onto them through :data:`mapper_registry`.
The domain therefore never imports SQLAlchemy, and there's no second "model" class
hierarchy to keep in sync with it.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import DateTime, Dialect, Enum, MetaData, TypeDecorator
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import registry

from mindos.shared.infrastructure.unit_of_work import SqlAlchemyUnitOfWork

#: Deterministic constraint names, so Alembic migrations are stable across machines.
metadata = MetaData(
    naming_convention={
        "ix": "ix_%(table_name)s_%(column_0_N_name)s",
        "uq": "uq_%(table_name)s_%(column_0_N_name)s",
        "ck": "ck_%(table_name)s_%(constraint_name)s",
        "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
        "pk": "pk_%(table_name)s",
    }
)

#: The one mapping registry. Every module maps its aggregates through it.
mapper_registry = registry(metadata=metadata)


class UtcDateTime(TypeDecorator[datetime]):
    """A timestamp column that always round-trips as a timezone-aware UTC ``datetime``.

    PostgreSQL keeps the offset, but other drivers (SQLite in tests) return naive values.
    Normalising here means domain code never compares naive with aware instants.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Reject naive datetimes on the way in; they're always a bug."""
        if value is not None and value.tzinfo is None:
            raise ValueError("Naive datetime passed to a UTC column; use the injected Clock.")
        return value

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Attach UTC to values the driver returned without an offset."""
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value


def text_enum(enum_type: type[StrEnum], name: str) -> Enum:
    """Build a text column constrained to a ``StrEnum``'s values.

    Stored as text with a CHECK constraint rather than a native PostgreSQL enum, so adding
    a value is a one-line migration instead of an ``ALTER TYPE``.

    Args:
        enum_type: The domain enum.
        name: Constraint name.

    Returns:
        The column type.
    """
    return Enum(
        enum_type,
        name=name,
        native_enum=False,
        create_constraint=True,
        length=32,
        values_callable=lambda members: [member.value for member in members],
    )


def create_engine(url: str, *, pool_size: int = 10) -> AsyncEngine:
    """Create the async engine.

    Args:
        url: SQLAlchemy URL, such as ``postgresql+asyncpg://...``.
        pool_size: Connections kept open. Each entry point sizes its own pool.

    Returns:
        The engine.
    """
    options: dict[str, Any] = {"pool_pre_ping": True}
    if not url.startswith("sqlite"):
        options |= {"pool_size": pool_size, "max_overflow": pool_size}
    return create_async_engine(url, **options)


@dataclass(slots=True)
class SqlScope:
    """The scope a handler factory receives: one ORM session and its unit of work.

    Attributes:
        session: The session every repository in this call shares.
        unit_of_work: Commits or rolls back that session.
    """

    session: AsyncSession
    unit_of_work: SqlAlchemyUnitOfWork


def sql_scope_factory(
    session_factory: async_sessionmaker[AsyncSession],
) -> Callable[[], AbstractAsyncContextManager[SqlScope]]:
    """Return a callable that opens one :class:`SqlScope` per mediator call.

    Args:
        session_factory: Creates sessions bound to the engine.

    Returns:
        A zero-argument async context manager factory, as the mediator expects.
    """

    @asynccontextmanager
    async def open_scope() -> AsyncIterator[SqlScope]:
        async with session_factory() as session:
            yield SqlScope(session=session, unit_of_work=SqlAlchemyUnitOfWork(session))

    return open_scope


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    """Create the session factory.

    ``expire_on_commit`` is off so aggregates stay readable after commit; handlers return
    data from them once the transaction behaviour has committed.

    Args:
        engine: The async engine.

    Returns:
        The session factory.
    """
    return async_sessionmaker(engine, expire_on_commit=False)
