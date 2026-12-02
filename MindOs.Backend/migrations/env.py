"""Alembic environment: async engine, URL from settings, metadata from every module."""

from __future__ import annotations

import asyncio
import os
from typing import Any

from alembic import context
from sqlalchemy.engine import Connection

# Importing the repositories maps every module's tables onto the shared metadata.
import mindos.modules.ai_settings.infrastructure.repositories
import mindos.modules.identity.infrastructure.repositories
import mindos.modules.voice.infrastructure.repositories  # noqa: F401
from mindos.shared.infrastructure.database import UtcDateTime, create_engine, metadata

DATABASE_URL = os.environ.get(
    "DATABASE_URL",
    "postgresql+asyncpg://mindos:mindos_dev_password@localhost:5432/mindos_backend",
)


def _render_item(type_: str, obj: Any, autogen_context: Any) -> str | bool:
    # Migrations must not import app code: render app column types as plain SQLAlchemy.
    if type_ == "type" and isinstance(obj, UtcDateTime):
        return "sa.DateTime(timezone=True)"
    return False


def _run(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=metadata,
        compare_type=True,
        render_item=_render_item,
    )
    with context.begin_transaction():
        context.run_migrations()


async def _run_async() -> None:
    engine = create_engine(DATABASE_URL, pool_size=1)
    async with engine.connect() as connection:
        await connection.run_sync(_run)
    await engine.dispose()


if context.is_offline_mode():
    context.configure(url=DATABASE_URL, target_metadata=metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    asyncio.run(_run_async())
