"""Redis implementation of the :class:`~mindos.shared.application.Cache` port."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from pydantic import TypeAdapter
from redis.asyncio import Redis

# Building a TypeAdapter is comparatively expensive; one per type is enough.
_ADAPTERS: dict[Any, TypeAdapter[Any]] = {}


def _adapter[T](type_: type[T]) -> TypeAdapter[T]:
    adapter = _ADAPTERS.get(type_)
    if adapter is None:
        adapter = _ADAPTERS[type_] = TypeAdapter(type_)
    return adapter


class RedisCache:
    """Typed values in Redis, serialised as JSON through Pydantic.

    Keys are namespaced (``mindos:<key>``) so the backend can share a Redis instance.
    """

    def __init__(self, redis: Redis, namespace: str = "mindos") -> None:
        """Create the cache.

        Args:
            redis: An asyncio Redis client.
            namespace: Prefix for every key.
        """
        self._redis = redis
        self._namespace = namespace

    async def get[T](self, key: str, type_: type[T]) -> T | None:
        """Read and deserialise a value; ``None`` when missing."""
        raw = await self._redis.get(self._key(key))
        return None if raw is None else _adapter(type_).validate_json(raw)

    async def set(self, key: str, value: object, ttl: timedelta) -> None:
        """Serialise and store a value with an expiry."""
        payload = _adapter(type(value)).dump_json(value)
        await self._redis.set(self._key(key), payload, ex=ttl)

    async def take[T](self, key: str, type_: type[T]) -> T | None:
        """Read and delete in one atomic ``GETDEL``, so a value is usable once only."""
        raw = await self._redis.getdel(self._key(key))
        return None if raw is None else _adapter(type_).validate_json(raw)

    async def delete(self, key: str) -> None:
        """Remove a value."""
        await self._redis.delete(self._key(key))

    def _key(self, key: str) -> str:
        return f"{self._namespace}:{key}"
