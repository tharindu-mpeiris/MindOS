"""``POST /api/auth/refresh``."""

from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, Response

from mindos.modules.identity.application.dtos import AuthTokens
from mindos.modules.identity.application.features.refresh_session.command import RefreshSession
from mindos.shared.presentation.dependencies import MediatorDep
from mindos.shared.presentation.rate_limit import rate_limited
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.post(
    "/refresh",
    response_model=AuthTokens,
    summary="Rotate the refresh token",
    dependencies=[Depends(rate_limited("auth.refresh", 30, timedelta(minutes=1)))],
)
async def refresh_session(body: RefreshSession, mediator: MediatorDep) -> Response:
    """Return a new token pair. The old refresh token stops working."""
    return respond(await mediator.send(body))
