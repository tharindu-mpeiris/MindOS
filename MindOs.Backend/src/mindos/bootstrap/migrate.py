"""The migration entry point: ``python -m mindos.bootstrap.migrate``.

Creates the backend's database if it doesn't exist yet, then applies every Alembic
migration. The Compose ``backend-migrate`` service runs it once before the API starts, so the
API never boots against an old schema and never migrates on start-up itself.
"""

from __future__ import annotations

import asyncio
import logging
import os
from pathlib import Path

import asyncpg
from alembic import command
from alembic.config import Config
from sqlalchemy.engine import make_url

_log = logging.getLogger("mindos.migrate")
_ALEMBIC_INI = Path(__file__).resolve().parents[3] / "alembic.ini"


async def ensure_database(url: str) -> None:
    """Create the database named in ``url`` when it's missing.

    Connects to the server's ``postgres`` maintenance database to do so. Existing Postgres
    volumes predate this database, and the image's init scripts run only on a fresh volume.

    Args:
        url: SQLAlchemy URL of the target database.
    """
    target = make_url(url)
    if not target.drivername.startswith("postgresql"):
        return
    connection = await asyncpg.connect(
        user=target.username,
        password=target.password,
        host=target.host,
        port=target.port or 5432,
        database="postgres",
    )
    try:
        exists = await connection.fetchval(
            "SELECT 1 FROM pg_database WHERE datname = $1", target.database
        )
        if not exists:
            # Identifiers can't be parameters; the name comes from our own configuration.
            await connection.execute(f'CREATE DATABASE "{target.database}"')
            _log.info("created database", extra={"database": target.database})
    finally:
        await connection.close()


def main() -> None:
    """Ensure the database exists, then upgrade it to the latest revision."""
    logging.basicConfig(level=logging.INFO)
    url = os.environ["DATABASE_URL"]
    asyncio.run(ensure_database(url))
    command.upgrade(Config(str(_ALEMBIC_INI)), "head")


if __name__ == "__main__":
    main()
