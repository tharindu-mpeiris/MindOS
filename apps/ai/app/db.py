"""Async Postgres pool with pgvector support.

The API owns the schema (via Prisma); this service only reads/writes the
`embeddings` table. We share the same DATABASE_URL but strip Prisma-only query
params (e.g. `?schema=public`) that asyncpg does not understand.
"""
from __future__ import annotations

from urllib.parse import urlsplit, urlunsplit

import asyncpg
from pgvector.asyncpg import register_vector

from .config import get_settings

_pool: asyncpg.Pool | None = None


def _normalize_dsn(url: str) -> str:
    parts = urlsplit(url)
    # Drop the query string (Prisma's ?schema=public etc.).
    return urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))


async def _init_connection(conn: asyncpg.Connection) -> None:
    await register_vector(conn)


async def get_pool() -> asyncpg.Pool:
    global _pool
    if _pool is None:
        settings = get_settings()
        _pool = await asyncpg.create_pool(
            _normalize_dsn(settings.database_url),
            min_size=1,
            max_size=10,
            init=_init_connection,
        )
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None
