"""``POST /api/auth/desktop/exchange``."""

from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, Response

from mindos.modules.identity.application.dtos import AuthTokens
from mindos.modules.identity.application.features.exchange_desktop_code.command import (
    ExchangeDesktopCode,
)
from mindos.shared.presentation.dependencies import MediatorDep
from mindos.shared.presentation.rate_limit import rate_limited
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.post(
    "/desktop/exchange",
    response_model=AuthTokens,
    summary="Redeem the one-time sign-in code",
    dependencies=[Depends(rate_limited("auth.exchange", 20, timedelta(minutes=1)))],
)
async def exchange_desktop_code(body: ExchangeDesktopCode, mediator: MediatorDep) -> Response:
    """Return access and refresh tokens for a completed desktop sign-in."""
    return respond(await mediator.send(body))
