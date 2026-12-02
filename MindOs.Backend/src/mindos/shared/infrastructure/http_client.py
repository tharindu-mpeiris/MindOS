"""The one outbound HTTP client, shared by every adapter."""

from __future__ import annotations

import httpx


def create_http_client(timeout_seconds: float = 10.0) -> httpx.AsyncClient:
    """Create the shared ``httpx.AsyncClient``.

    One client means one connection pool and one place for timeouts and transport retries.
    Retries cover connection failures only; HTTP-level retries are each adapter's decision,
    because only it knows whether a call is safe to repeat.

    Args:
        timeout_seconds: Total timeout per request.

    Returns:
        The client. Close it on shutdown.
    """
    return httpx.AsyncClient(
        timeout=httpx.Timeout(timeout_seconds, connect=5.0),
        transport=httpx.AsyncHTTPTransport(retries=2),
        headers={"User-Agent": "mindos-backend"},
        follow_redirects=False,
    )
