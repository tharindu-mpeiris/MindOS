"""Redis implementation of the :class:`~mindos.shared.application.RateLimiter` port."""

from __future__ import annotations

from datetime import timedelta

from redis.asyncio import Redis

from mindos.shared.application import RateLimitDecision


class RedisRateLimiter:
    """Fixed-window counter: ``INCR`` plus an expiry set on the window's first hit.

    Fixed windows are coarse but cheap and predictable, which suits the abuse limits here
    (session starts, catalog calls). The retry interval is the real time left in the
    window, so clients can tell the user exactly how long to wait.
    """

    def __init__(self, redis: Redis, namespace: str = "mindos:rl") -> None:
        """Create the limiter.

        Args:
            redis: An asyncio Redis client.
            namespace: Prefix for every counter key.
        """
        self._redis = redis
        self._namespace = namespace

    async def hit(self, key: str, limit: int, window: timedelta) -> RateLimitDecision:
        """Count one request against ``key`` and decide whether it is within ``limit``."""
        counter = f"{self._namespace}:{key}"
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.incr(counter)
            pipe.expire(counter, window, nx=True)
            pipe.ttl(counter)
            count, _, ttl = await pipe.execute()
        if int(count) <= limit:
            return RateLimitDecision(allowed=True, retry_after_seconds=0)
        return RateLimitDecision(allowed=False, retry_after_seconds=max(int(ttl), 1))
