"""One rate-limit dependency factory for every limited route."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import timedelta

from fastapi import Request

from mindos.shared.domain import Error
from mindos.shared.presentation.dependencies import client_ip, get_services, optional_user
from mindos.shared.presentation.responses import ProblemError

type KeyFunc = Callable[[Request], str]
"""Derives the partition key (who is being limited) from the request."""


def by_user_or_ip(request: Request) -> str:
    """Partition by signed-in user, falling back to IP for anonymous callers."""
    user = optional_user(request)
    return f"user:{user.user_id}" if user else f"ip:{client_ip(request)}"


def by_ip_and_device(request: Request) -> str:
    """Partition anonymous callers by IP plus the desktop's ``X-Device-Id`` header."""
    device = request.headers.get("X-Device-Id", "none")[:64]
    return f"ip:{client_ip(request)}:device:{device}"


def rate_limited(
    name: str,
    limit: int,
    window: timedelta,
    key: KeyFunc = by_user_or_ip,
) -> Callable[[Request], Awaitable[None]]:
    """Build a route dependency that enforces a fixed-window limit.

    Use it as ``dependencies=[Depends(rate_limited("voice.start", 6, timedelta(minutes=1)))]``.

    Args:
        name: The limit's name; also namespaces its counters.
        limit: Requests allowed per window.
        window: The window length.
        key: How to partition callers. Defaults to user, then IP.

    Returns:
        An async dependency that raises a 429 ProblemDetails with ``Retry-After`` when the
        limit is exceeded.
    """

    async def enforce(request: Request) -> None:
        decision = await get_services(request).rate_limiter.hit(
            f"{name}:{key(request)}", limit, window
        )
        if not decision.allowed:
            raise ProblemError(
                Error.rate_limited(
                    "rate_limited", "Too many requests. Give it a moment and try again."
                ),
                headers={"Retry-After": str(decision.retry_after_seconds)},
            )

    return enforce
