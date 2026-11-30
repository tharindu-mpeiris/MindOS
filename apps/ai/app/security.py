"""Internal service authentication.

The AI service is never exposed to browsers — only the NestJS API calls it,
presenting a shared secret. Requests without the correct token are rejected.
"""
from __future__ import annotations

from fastapi import Header, HTTPException, status

from .config import get_settings


async def require_internal_token(
    x_internal_token: str | None = Header(default=None),
) -> None:
    expected = get_settings().internal_service_token
    if not x_internal_token or x_internal_token != expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid internal service token",
        )
